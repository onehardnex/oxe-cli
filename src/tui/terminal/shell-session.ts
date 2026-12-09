import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { accessSync, constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * ShellSession — one integrated-terminal tab's shell process.
 *
 * PTY strategy (no native dependency required):
 * - Spawns a real shell (`$SHELL` → `bash` → `sh` on Unix, `cmd.exe` on Windows)
 *   with piped stdin/stdout/stderr so Ink keeps full control of the screen.
 * - Streams output line-by-line into the tab's scrollback buffer (ANSI preserved).
 * - Forwards user keystrokes to shell stdin (interactive input/output).
 * - Propagates terminal resize via `COLUMNS`/`LINES` env + `SIGWINCH` (PTY-like).
 * - Full lifecycle: spawn → running → exit (code/signal) → kill/restart.
 *
 * If `node-pty` is installed, `trySpawnWithNodePty()` uses it for a true PTY
 * (with real TTY allocation); otherwise this pipe-based session is used.
 * Either way the TUI API (`write`, `kill`, `resize`, `onData`, `onExit`) is identical.
 */

export interface ShellSessionEvents {
  onData?: (chunk: string) => void;
  onExit?: (info: { exitCode: number | null; signal: NodeJS.Signals | null }) => void;
  onSpawn?: (pid: number | undefined) => void;
}

export interface ShellSessionOptions {
  cwd: string;
  shell?: string;
  columns?: number;
  rows?: number;
  env?: Record<string, string>;
}

const MAX_BUFFER_LINES = 1000;
const require = createRequire(import.meta.url);

interface NodePtyProcess {
  pid: number;
  write(data: string): void;
  kill(signal?: string): void;
  resize(columns: number, rows: number): void;
  onData(callback: (data: string) => void): { dispose(): void };
  onExit(callback: (event: { exitCode: number; signal?: number }) => void): { dispose(): void };
}
interface NodePtyModule {
  spawn(file: string, args: string[], options: Record<string, unknown>): NodePtyProcess;
}

function loadNodePty(): NodePtyModule | undefined {
  try {
    return require('node-pty') as NodePtyModule;
  } catch {
    return undefined;
  }
}

function findExecutable(name: string): string | undefined {
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // continue
    }
  }
  return undefined;
}

function quoteForShell(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function resolveShellExecutable(explicit?: string): string {
  if (explicit && explicit.trim().length > 0) {
    return explicit;
  }
  if (process.platform === 'win32') {
    return process.env.COMSPEC ?? 'cmd.exe';
  }
  const fromEnv = process.env.SHELL;
  if (fromEnv && fromEnv.trim().length > 0) {
    // SHELL is often an absolute path like /data/data/com.termux/files/usr/bin/bash
    return path.basename(fromEnv);
  }
  // Termux / Android: bash is the reliable default; fall back to sh
  return 'bash';
}

export function isShellAvailable(shell: string): boolean {
  // Best-effort check without spawning: try `which`-style lookup via PATH
  const pathEnv = process.env.PATH ?? '';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      try {
        accessSync(path.join(dir, shell + ext), constants.X_OK);
        return true;
      } catch {
        // continue searching
      }
    }
  }
  // If PATH lookup fails (e.g. minimal Termux env), still try the shell name —
  // spawn() will surface ENOENT via onExit if it truly does not exist.
  return true;
}

export class ShellSession {
  private child: ChildProcess | undefined;
  private pty: NodePtyProcess | undefined;
  private ptyRunning = false;
  private readonly events: ShellSessionEvents;
  private readonly cwd: string;
  private readonly shell: string;
  private columns: number;
  private rows: number;
  private extraEnv: Record<string, string>;
  private lineBuffer = '';
  private outputLines: string[] = [];
  private started = false;

  constructor(options: ShellSessionOptions, events: ShellSessionEvents = {}) {
    this.cwd = path.resolve(options.cwd);
    this.shell = resolveShellExecutable(options.shell);
    this.columns = options.columns ?? 80;
    this.rows = options.rows ?? 24;
    this.extraEnv = options.env ?? {};
    this.events = events;
  }

  get pid(): number | undefined {
    return this.pty?.pid ?? this.child?.pid;
  }

  get isRunning(): boolean {
    return this.pty ? this.ptyRunning : Boolean(this.child && this.child.exitCode === null && this.child.signalCode === null);
  }

  get shellName(): string {
    return this.shell;
  }

  get lines(): readonly string[] {
    return this.outputLines;
  }

  start(): void {
    if (this.started && this.isRunning) {
      return;
    }
    this.started = true;

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TERM: process.env.TERM ?? 'xterm-256color',
      COLUMNS: String(this.columns),
      LINES: String(this.rows),
      ...this.extraEnv,
    };

    // Prefer node-pty when the optional native dependency is available. It
    // provides actual PTY allocation and ioctl-based resize for foreground apps.
    const nodePty = loadNodePty();
    if (nodePty) {
      try {
        const pty = nodePty.spawn(this.shell, process.platform === 'win32' ? [] : ['-i'], {
          name: 'xterm-256color',
          cols: this.columns,
          rows: this.rows,
          cwd: this.cwd,
          env,
        });
        this.pty = pty;
        this.ptyRunning = true;
        this.events.onSpawn?.(pty.pid);
        pty.onData((chunk) => this.handleData(chunk));
        pty.onExit(({ exitCode }) => {
          this.ptyRunning = false;
          this.pty = undefined;
          if (this.lineBuffer.length > 0) {
            this.pushLine(this.lineBuffer);
            this.lineBuffer = '';
          }
          this.events.onExit?.({ exitCode, signal: null });
        });
        this.pushWelcomeLines();
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.pushLine(`[pty] node-pty unavailable (${message}); using script/pipe fallback.`);
      }
    }

    // On Unix prefer util-linux/macOS `script` to allocate a real PTY for child
    // programs (colors, line editing, interactive npm/git/composer/php). When
    // unavailable or on Windows, fall back to interactive shell over pipes.
    const scriptBin = process.platform === 'win32' ? undefined : findExecutable('script');
    const shellCommand = `${quoteForShell(this.shell)} -i`;
    const executable = scriptBin ?? this.shell;
    const args = scriptBin
      ? (process.platform === 'darwin'
          ? ['-q', '-c', shellCommand, '/dev/null']
          : ['-qefc', shellCommand, '/dev/null'])
      : process.platform === 'win32'
        ? []
        : ['-i'];

    let child: ChildProcess;
    try {
      child = spawn(executable, args, {
        cwd: this.cwd,
        env,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.pushLine(`[shell] Failed to spawn ${this.shell}: ${message}`);
      this.events.onExit?.({ exitCode: 127, signal: null });
      return;
    }

    this.child = child;

    child.on('spawn', () => {
      this.events.onSpawn?.(child.pid);
    });

    child.stdout?.on('data', (chunk: Buffer) => {
      this.handleData(chunk.toString('utf8'));
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      this.handleData(chunk.toString('utf8'));
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      this.pushLine(`[shell] ${this.shell}: ${err.message} (code ${err.code ?? '?'})`);
      this.pushLine(`[shell] Hint: install ${this.shell} or set SHELL env, then Ctrl+Shift++ for a new tab.`);
      this.events.onExit?.({ exitCode: 127, signal: null });
    });

    child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
      // Flush any partial line
      if (this.lineBuffer.length > 0) {
        this.pushLine(this.lineBuffer);
        this.lineBuffer = '';
      }
      this.child = undefined;
      this.events.onExit?.({ exitCode: code, signal });
    });

    this.pushWelcomeLines();
  }

  /** Forward user input to shell stdin (interactive). Returns false when not running. */
  write(input: string): boolean {
    if (!this.isRunning) return false;
    try {
      if (this.pty) {
        this.pty.write(input);
      } else if (this.child?.stdin) {
        this.child.stdin.write(input);
      } else {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Graceful kill (SIGTERM → SIGKILL escalation after 3s). */
  kill(signal: NodeJS.Signals = 'SIGTERM'): void {
    if (!this.isRunning) return;
    if (this.pty) {
      try {
        this.pty.kill(signal);
      } catch {
        // already exited
      }
      return;
    }
    if (!this.child) return;
    try {
      this.child.kill(signal);
    } catch {
      return;
    }
    if (signal !== 'SIGKILL') {
      const child = this.child;
      const timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill('SIGKILL');
          } catch {
            // already dead
          }
        }
      }, 3000);
      timer.unref();
    }
  }

  /** Propagate terminal resize (PTY-like): update env + SIGWINCH. */
  resize(columns: number, rows: number): void {
    this.columns = Math.max(20, Math.floor(columns));
    this.rows = Math.max(5, Math.floor(rows));
    if (!this.isRunning) return;
    if (this.pty) {
      try {
        this.pty.resize(this.columns, this.rows);
      } catch {
        // PTY may have exited between event and resize
      }
      return;
    }
    if (!this.child) return;
    // Best-effort for script/pipe fallback: update shell signal; COLUMNS/LINES
    // were set on spawn, but only node-pty can ioctl-resize the PTY itself.
    try {
      this.child.kill('SIGWINCH');
    } catch {
      // SIGWINCH is Unix-only; ignore on Windows
    }
  }

  clear(): void {
    this.outputLines = [];
    this.lineBuffer = '';
  }

  private pushWelcomeLines(): void {
    this.pushLine(`OXE Terminal · ${this.shell} · ${this.cwd}`);
    this.pushLine('Ketik command langsung (npm, git, composer, php, ...) lalu Enter.');
    this.pushLine('Ctrl+Shift++ tab baru · Ctrl+Shift+1..9 pindah · Ctrl+Shift+T Log/Terminal.');
  }

  private handleData(text: string): void {
    // Normalize CRLF → LF for consistent rendering, preserve ANSI SGR codes
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    this.lineBuffer += normalized;
    const parts = this.lineBuffer.split('\n');
    // Last part is incomplete line (no trailing newline yet) — keep buffering
    this.lineBuffer = parts.pop() ?? '';
    for (const line of parts) {
      this.pushLine(line);
    }
    if (text.length > 0) {
      this.events.onData?.(text);
    }
  }

  private pushLine(line: string): void {
    this.outputLines.push(line);
    if (this.outputLines.length > MAX_BUFFER_LINES) {
      this.outputLines = this.outputLines.slice(this.outputLines.length - MAX_BUFFER_LINES);
    }
  }
}

/** True when optional `node-pty` is available for ioctl-capable sessions. */
export function hasNodePtySupport(): boolean {
  return loadNodePty() !== undefined;
}

export function getDefaultShellHint(): string {
  if (process.platform === 'win32') {
    return 'cmd.exe';
  }
  return os.platform() === 'android' ? 'bash (Termux)' : 'bash';
}
