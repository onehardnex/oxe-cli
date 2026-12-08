import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { registerBuiltInAdapters } from '../../src/adapters/index.js';
import { ProjectConfigManager } from '../../src/config/index.js';
import { CommandExecutor } from '../../src/core/executor/index.js';
import { CommandParser } from '../../src/core/parser/index.js';
import { AdapterRegistry } from '../../src/core/registry/index.js';
import { TranslationEngine } from '../../src/core/translator/index.js';
import type { OxeConfig } from '../../src/core/types/index.js';
import { OXE_VERSION } from '../../src/core/version.js';
import { ProjectRuntimeDetector } from '../../src/detection/index.js';
import { createSilentLogger } from '../../src/logger/index.js';
import { OxeApp } from '../../src/tui/app.js';
import type { TuiLaunchContext } from '../../src/tui/types.js';
import { stripAnsi } from '../../src/tui/utils/ansi.js';

function createTestContext(overrides: Partial<TuiLaunchContext> = {}): TuiLaunchContext {
  const registry = new AdapterRegistry();
  registerBuiltInAdapters(registry);
  const logger = createSilentLogger();
  const configManager = new ProjectConfigManager();
  const config: OxeConfig = configManager.createDefaultConfig({
    adapter: 'node',
    packageManager: 'npm',
    commands: {
      hello: {
        executable: process.execPath,
        args: ['-e', 'console.log("TUI_HELLO_OUTPUT_LINE")'],
        description: 'Say hello',
      },
      boom1: {
        executable: process.execPath,
        args: ['-e', 'console.error("BOOM_ONE_DETAIL"); process.exit(1)'],
        description: 'First failing cmd',
      },
      boom2: {
        executable: process.execPath,
        args: ['-e', 'console.error("BOOM_TWO_DETAIL"); process.exit(1)'],
        description: 'Second failing cmd',
      },
      laravel: {
        executable: process.execPath,
        args: [
          '-e',
          'console.log("\\x1b[44;37m INFO \\x1b[0m Server ready \\x1b[32mhttp://localhost:8000\\x1b[0m"); console.log("┌── ARTISAN BOX ──┐");',
        ],
        description: 'Decorated ANSI log',
      },
      manylines: {
        executable: process.execPath,
        args: [
          '-e',
          'for (let i = 1; i <= 18; i++) console.log("LINE_" + String(i).padStart(2, "0"));',
        ],
        description: 'Emit 18 lines for 1-line scroll testing',
      },
      danger: {
        executable: process.execPath,
        args: ['-e', 'console.log("DANGER" + "_EXECUTED")'],
        confirm: true,
        description: 'Guarded command',
      },
      sleeper: {
        executable: process.execPath,
        args: ['-e', 'console.log("SLEEPER_READY"); setInterval(() => {}, 1000);'],
        description: 'Long running task',
      },
    },
  });

  return {
    cwd: process.cwd(),
    config,
    configPath: `${process.cwd()}/oxe.config.json`,
    parser: new CommandParser(),
    registry,
    translator: new TranslationEngine(registry),
    executor: new CommandExecutor({ logger }),
    configManager,
    detector: new ProjectRuntimeDetector(registry, { logger }),
    logger,
    stdout: { write: () => true },
    isTTY: true,
    initialDetections: [],
    initialFramework: {
      detected: true,
      name: 'React + Ink',
      version: 'v5.0.1',
      category: 'cli-tui',
      runtimeId: 'node',
      indicatorFile: 'package.json',
      allDetected: [
        {
          name: 'React + Ink',
          version: 'v5.0.1',
          category: 'cli-tui',
          runtimeId: 'node',
          indicatorFile: 'package.json',
        },
      ],
    },
    initialRuntimeVersion: {
      runtimeName: 'Node.js',
      runtimeVersion: 'v20.20.2',
      runtimeAvailable: true,
      packageManagerName: 'npm',
      packageManagerVersion: 'v10.8.2',
      packageManagerAvailable: true,
    },
    skipVersionProbe: true,
    ...overrides,
  };
}

async function waitForOutput(
  getFrame: () => string | undefined,
  needle: string,
  timeoutMs = 5000,
): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const frame = stripAnsi(getFrame() ?? '');
    if (frame.includes(needle)) {
      return frame;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(
    `Timed out waiting for "${needle}". Last frame:\n${stripAnsi(getFrame() ?? '')}`,
  );
}

const delay = (ms = 25) => new Promise((r) => setTimeout(r, ms));

describe('OxeApp (React + Ink TUI — Revised Solid Header, Blank Idle, Lock, 1-Line Scroll, ANSI Logs)', () => {
  it('renders borderless solid block OXE CLI (blue/white), blank idle loader, and swapped footers across all 3 wireframes', () => {
    const ctx = createTestContext();

    // Landscape (wide desktop)
    const land = render(<OxeApp context={ctx} dimensions={{ columns: 126, rows: 28 }} />);
    const lFrame = stripAnsi(land.lastFrame() ?? '');
    expect(lFrame).toContain(`v${OXE_VERSION}`);
    expect(lFrame).toContain('INFORMATION');
    expect(lFrame).toContain('React + Ink v5.0.1');
    expect(lFrame).toContain('Node.js v20.20.2');
    expect(lFrame).toContain('npm v10.8.2');
    expect(lFrame).toContain('Terkoneksi');
    expect(lFrame).toContain('LOG { }');
    // Solid block FIGlet (`█`), borderless (row right under VersionDirBar has `██`, not `╭───`)
    const lLines = lFrame.split('\n');
    expect(lLines[3]).toContain('█');
    expect(lLines[3]!.startsWith('╭')).toBe(false);
    // Idle loader is BLANK — no `[········] idle` box on the footer!
    expect(lFrame).not.toContain('[········]');
    expect(lFrame).not.toContain('[······]');
    // Modern borderless chrome checks:
    // 1. Log uses left-only vertical side-line `┃` (zero right border `│`)
    const logHeaderLine = lLines.find((line) => line.includes('LOG { }'))!;
    expect(logHeaderLine).toContain('┃ LOG { }');
    expect(logHeaderLine.trimEnd().endsWith('│')).toBe(false);
    // 2. CommandInput uses thick left accent bar `▌` (no rounded box border!)
    const promptLine = lLines.find((line) => line.includes('oxe ❯'))!;
    expect(promptLine).toContain('▌');
    expect(promptLine.trimEnd().endsWith('│')).toBe(false);
    // 3. Footer OXE Detector is borderless (no `╭`/`╰`/`│` box!)
    const lFooter = lLines.find((line) => line.includes('OXE Detector'))!;
    expect(lFooter).toBeDefined();
    expect(lFooter).not.toContain('│');
    expect(lFooter.indexOf('OXE Detector')).toBeLessThan(20); // left side in landscape
    expect(lFooter).not.toContain('idle');
    expect(lFrame).not.toMatch(/Ctrl\+(?!\w)/);
    land.unmount();

    // Portrait (83x32 — Termux keyboard closed): solid ANSI Shadow + full "Framework: Belum terkoneksi"
    const unconnCtx = createTestContext({
      initialFramework: { detected: false, allDetected: [] },
    });
    const port = render(<OxeApp context={unconnCtx} dimensions={{ columns: 83, rows: 32 }} />);
    const pFrame = stripAnsi(port.lastFrame() ?? '');
    const pLines = pFrame.split('\n');
    expect(pFrame).toContain('Framework: Belum terkoneksi');
    expect(pLines[3]).toContain('█');
    expect(pLines[3]!.startsWith('╭')).toBe(false);
    const pLogLine = pLines.find((line) => line.includes('LOG { }'))!;
    expect(pLogLine.startsWith('┃ LOG { }')).toBe(true);
    expect(pLogLine.trimEnd().endsWith('│')).toBe(false);
    const pPromptLine = pLines.find((line) => line.includes('oxe ❯'))!;
    expect(pPromptLine.startsWith('▌')).toBe(true);
    const pFooter = pLines.find((line) => line.includes('OXE Detector'))!;
    expect(pFooter).toBeDefined();
    expect(pFooter).not.toContain('│');
    // Right side in portrait (left slot is blank spacer for loader)
    expect(pFooter.indexOf('OXE Detector')).toBeGreaterThan(15);
    expect(pFooter).not.toContain('idle');
    expect(pFrame).not.toMatch(/Ctrl\+(?!\w)/);
    port.unmount();

    // Medium (84x26 — Termux keyboard open)
    const med = render(<OxeApp context={ctx} dimensions={{ columns: 84, rows: 26 }} />);
    const mFrame = stripAnsi(med.lastFrame() ?? '');
    expect(mFrame).toContain('INFORMATION');
    expect(mFrame.split('\n')[3]).toContain('█');
    expect(mFrame.split('\n')[3]!.startsWith('╭')).toBe(false);
    expect(mFrame).not.toContain('[········]');
    expect(mFrame).not.toMatch(/Ctrl\+(?!\w)/);
    med.unmount();
  });

  it('auto-collapses previous logs (including errors!) when a new log arrives, unless locked with Ctrl+L', async () => {
    const ctx = createTestContext();
    const { stdin, lastFrame, unmount } = render(
      <OxeApp context={ctx} dimensions={{ columns: 124, rows: 32 }} />,
    );

    // 1. Run failing command `boom1` -> wait until exited (`"status": "failed"`) & auto-expanded
    await delay();
    stdin.write('boom1');
    await delay();
    stdin.write('\r');
    await waitForOutput(lastFrame, '"status": "failed"');
    await waitForOutput(lastFrame, 'BOOM_ONE_DETAIL');
    await delay(30);

    // 2. Run failing command `boom2` -> `boom1` MUST auto-collapse immediately!
    stdin.write('boom2');
    await delay();
    stdin.write('\r');
    await waitForOutput(lastFrame, '"cmd": "boom2"');
    await waitForOutput(lastFrame, '"exitCode": 1');
    const afterBoom2 = await waitForOutput(lastFrame, 'BOOM_TWO_DETAIL');
    await waitForOutput(lastFrame, '│ idle');
    expect(afterBoom2).not.toContain('BOOM_ONE_DETAIL');
    expect(afterBoom2).toContain('"cmd": "boom1", "status": "failed"');

    // 3. Press Ctrl+L (\x0c) to LOCK `boom2` so it stays open across new logs!
    stdin.write('\x0c');
    const lockedFrame = await waitForOutput(lastFrame, '[LOCK]');
    expect(lockedFrame).toContain('[1 LOCK]');

    // 4. Run `hello` -> locked `boom2` MUST REMAIN OPEN with BOOM_TWO_DETAIL visible!
    stdin.write('hello');
    await delay();
    stdin.write('\r');
    const afterHello = await waitForOutput(lastFrame, '"cmd": "hello"');
    expect(afterHello).toContain('BOOM_TWO_DETAIL');
    expect(afterHello).toContain('[LOCK]');

    // 5. Enter Log mode & press `c` (collapse all) -> locked `boom2` STILL stays open!
    stdin.write('\x0b'); // Ctrl+K
    await waitForOutput(lastFrame, '● FOKUS');
    stdin.write('c');
    await delay(40);
    expect(stripAnsi(lastFrame() ?? '')).toContain('BOOM_TWO_DETAIL');

    // 6. Navigate up to `boom2`, unlock with Ctrl+L, press `c` -> collapses cleanly!
    stdin.write('\x1b[A');
    await delay();
    stdin.write('\x0c');
    await delay(40);
    expect(stripAnsi(lastFrame() ?? '')).not.toContain('[1 LOCK]');
    stdin.write('c');
    await delay(40);
    expect(stripAnsi(lastFrame() ?? '')).not.toContain('BOOM_TWO_DETAIL');

    unmount();
  });

  it('supports Ctrl+V 1-line scroll mode (↑/↓ shifts viewport strictly 1 row at a time from top to bottom)', async () => {
    const ctx = createTestContext();
    const { stdin, lastFrame, unmount } = render(
      <OxeApp context={ctx} dimensions={{ columns: 100, rows: 20 }} />,
    );

    await delay();
    stdin.write('manylines');
    await delay();
    stdin.write('\r');
    await waitForOutput(lastFrame, '"cmd": "manylines"');
    await waitForOutput(lastFrame, '"status": "ok"');

    // Focus log & expand `manylines` (18 output lines + JSON fields > small viewport)
    stdin.write('\x0b'); // Ctrl+K
    await waitForOutput(lastFrame, '● FOKUS');
    stdin.write('\r');
    await waitForOutput(lastFrame, '"output": [');

    // Activate 1-line scroll mode with Ctrl+V (\x16)
    stdin.write('\x16');
    const lineModeFrame = await waitForOutput(lastFrame, '● BARIS');
    const matchStart = /● BARIS (\d+)\/(\d+)/.exec(lineModeFrame);
    expect(matchStart).not.toBeNull();
    const totalPositions = Number(matchStart![2]);
    expect(totalPositions).toBeGreaterThan(5);

    // Jump to top (`g`) -> row 1/N
    stdin.write('g');
    await waitForOutput(lastFrame, `● BARIS 1/${totalPositions}`);

    // Down arrow shifts STRICTLY +1 line -> 2/N, then 3/N
    stdin.write('\x1b[B');
    await waitForOutput(lastFrame, `● BARIS 2/${totalPositions}`);
    stdin.write('\x1b[B');
    await waitForOutput(lastFrame, `● BARIS 3/${totalPositions}`);

    // Up arrow shifts STRICTLY -1 line -> 2/N
    stdin.write('\x1b[A');
    await waitForOutput(lastFrame, `● BARIS 2/${totalPositions}`);

    // Jump to bottom (`G`) -> N/N, seeing LINE_18!
    stdin.write('G');
    const bottomFrame = await waitForOutput(
      lastFrame,
      `● BARIS ${totalPositions}/${totalPositions}`,
    );
    expect(bottomFrame).toContain('LINE_18');

    // Up arrow from bottom shifts STRICTLY -1 line -> (N-1)/N
    stdin.write('\x1b[A');
    await waitForOutput(lastFrame, `● BARIS ${totalPositions - 1}/${totalPositions}`);

    // Press Ctrl+V again -> exits 1-line mode back to per-log focus (`● FOKUS`)
    stdin.write('\x16');
    await waitForOutput(lastFrame, '● FOKUS');

    unmount();
  });

  it('preserves decorated ANSI logs (e.g. Laravel Artisan colors & box art) without escaping \\u001b', async () => {
    const ctx = createTestContext();
    const { stdin, lastFrame, unmount } = render(
      <OxeApp context={ctx} dimensions={{ columns: 124, rows: 28 }} />,
    );

    await delay();
    stdin.write('laravel');
    await delay();
    stdin.write('\r');
    await waitForOutput(lastFrame, '"cmd": "laravel"');
    await waitForOutput(lastFrame, '"status": "ok"');

    stdin.write('\x0b'); // Ctrl+K
    await waitForOutput(lastFrame, '● FOKUS');
    stdin.write('\r'); // Enter to expand
    const plain = await waitForOutput(lastFrame, 'ARTISAN BOX');
    expect(plain).toContain('INFO  Server ready http://localhost:8000');
    expect(plain).toContain('┌── ARTISAN BOX ──┐');
    expect(plain).not.toContain('\\u001b');
    expect(plain).not.toContain('[stderr]');

    // Also test `clear` command clears logs cleanly
    stdin.write('\x1b'); // Esc back to input
    await delay(30);
    stdin.write('clear');
    await delay();
    stdin.write('\r');
    await waitForOutput(lastFrame, 'Output cleared.');

    unmount();
  });

  it('shows active OpenCode bouncing loader while running, hides box completely once cancelled with Ctrl+C', async () => {
    const onExit = vi.fn();
    const ctx = createTestContext();
    const { stdin, lastFrame, unmount } = render(
      <OxeApp context={ctx} onExit={onExit} dimensions={{ columns: 124, rows: 28 }} />,
    );

    // Before running: loader area is blank
    expect(stripAnsi(lastFrame() ?? '')).not.toContain('■');
    expect(stripAnsi(lastFrame() ?? '')).not.toContain('[········]');

    await delay();
    stdin.write('sleeper');
    await delay();
    stdin.write('\r');

    const liveFrame = await waitForOutput(lastFrame, 'SLEEPER_READY');
    expect(liveFrame).toContain('■');
    expect(liveFrame).toContain('"status": "running"');

    stdin.write('\x03'); // Ctrl+C
    const cancelled = await waitForOutput(lastFrame, '"status": "cancelled"');
    // Loader box disappears completely back to blank when idle!
    expect(cancelled).not.toContain('■');
    expect(cancelled).not.toContain('[········]');
    expect(onExit).not.toHaveBeenCalled();

    unmount();
  });

  it('shows interactive confirmation prompt for confirm:true commands (decline & approve) and exits on Ctrl+D', async () => {
    const onExit = vi.fn();
    const ctx = createTestContext();
    const { stdin, lastFrame, unmount } = render(
      <OxeApp context={ctx} onExit={onExit} dimensions={{ columns: 124, rows: 30 }} />,
    );

    await delay();
    stdin.write('danger');
    await delay();
    stdin.write('\r');
    await waitForOutput(lastFrame, 'CONFIRM EXECUTION');
    stdin.write('n');
    const declined = await waitForOutput(lastFrame, '"status": "cancelled"');
    expect(declined).not.toContain('DANGER_EXECUTED');

    stdin.write('danger');
    await delay();
    stdin.write('\r');
    await waitForOutput(lastFrame, 'CONFIRM EXECUTION');
    stdin.write('y');
    await waitForOutput(lastFrame, '"status": "ok"');

    stdin.write('\x0b');
    await waitForOutput(lastFrame, '● FOKUS');
    stdin.write('\r');
    await waitForOutput(lastFrame, 'DANGER_EXECUTED');

    stdin.write('\x04'); // Ctrl+D
    await delay(40);
    expect(onExit).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('shows zoom/too-small warning screen below 50x19, ignores blind typing, restores session on resize, and exits on single Ctrl+C / Ctrl+D', async () => {
    const onExitCtrlC = vi.fn();
    const ctx = createTestContext();

    // Bordered small screen (44x16)
    const small = render(
      <OxeApp context={ctx} onExit={onExitCtrlC} dimensions={{ columns: 44, rows: 16 }} />,
    );
    const smallFrame = stripAnsi(small.lastFrame() ?? '');
    expect(smallFrame).toContain('Layar terlalu zoom/besar');
    expect(smallFrame).toContain('Perkecil agar dapat menggunakan');
    expect(smallFrame).toContain('oxe-lite');
    expect(smallFrame).toContain('CLI biasa');
    expect(smallFrame).toContain('44×16');
    expect(smallFrame).toContain('50×19');
    expect(smallFrame).toContain('Ctrl+C');
    expect(smallFrame).toContain('Ctrl+D');
    expect(smallFrame).not.toContain('LOG { }');

    // Blind command typing must NOT run while zoomed in
    small.stdin.write('hello\r');
    await delay(60);

    // Resizing back to normal width/height restores the full TUI seamlessly
    small.rerender(
      <OxeApp context={ctx} onExit={onExitCtrlC} dimensions={{ columns: 83, rows: 26 }} />,
    );
    const restored = await waitForOutput(small.lastFrame, 'LOG { }');
    expect(restored).not.toContain('TUI_HELLO_OUTPUT_LINE');
    expect(restored).not.toContain('Layar terlalu zoom/besar');

    // Shrink back down -> single Ctrl+C exits immediately (no double press needed)
    small.rerender(
      <OxeApp context={ctx} onExit={onExitCtrlC} dimensions={{ columns: 44, rows: 16 }} />,
    );
    await waitForOutput(small.lastFrame, 'Layar terlalu zoom/besar');
    small.stdin.write('\x03'); // single Ctrl+C
    await delay(40);
    expect(onExitCtrlC).toHaveBeenCalledTimes(1);
    small.unmount();

    // Extreme zoom ultra-compact borderless fallback (26x8) + Ctrl+D exit
    const onExitCtrlD = vi.fn();
    const tiny = render(
      <OxeApp context={ctx} onExit={onExitCtrlD} dimensions={{ columns: 26, rows: 8 }} />,
    );
    const tinyFrame = stripAnsi(tiny.lastFrame() ?? '');
    expect(tinyFrame).toContain('Layar terlalu zoom/besar');
    expect(tinyFrame).toContain('oxe-lite');
    expect(tinyFrame).not.toContain('╭'); // borderless on extreme zoom
    await delay();
    tiny.stdin.write('\x04'); // Ctrl+D
    await delay(40);
    expect(onExitCtrlD).toHaveBeenCalledTimes(1);
    tiny.unmount();
  });

  it('opens live `/` slash-command popup with arrow scrolling, opens centered `/help` modal on Enter, filters live, executes selected command, and closes via Ctrl+X', async () => {
    const ctx = createTestContext();
    const { stdin, lastFrame, unmount } = render(
      <OxeApp context={ctx} dimensions={{ columns: 83, rows: 26 }} />,
    );

    await delay();
    // 1. Typing `/` immediately opens the floating slash-command popup listing all commands
    stdin.write('/');
    const slashFrame = await waitForOutput(lastFrame, 'COMMANDS (/)');
    expect(slashFrame).toContain('/help');
    expect(slashFrame).toContain('/commands');
    expect(slashFrame).toContain('/shortcuts');
    expect(slashFrame).toContain('Ctrl+X tutup');
    expect(slashFrame).toContain('SLASH');
    expect(slashFrame).not.toMatch(/Ctrl\+(?!\w)/);

    // 2. Scroll with Down/Up arrows (`1/N` -> `2/N` -> `1/N`)
    const countMatch = /1\/(\d+)/.exec(slashFrame);
    expect(countMatch).not.toBeNull();
    const totalSlash = Number(countMatch![1]);
    expect(totalSlash).toBeGreaterThan(10);

    stdin.write('\x1b[B'); // Down arrow
    await waitForOutput(lastFrame, `2/${totalSlash}`);
    stdin.write('\x1b[A'); // Up arrow back to 1/N (`/help`)
    await waitForOutput(lastFrame, `1/${totalSlash}`);

    // 3. Ctrl+X (`\x18`) closes the live `/` popup immediately!
    stdin.write('\x18');
    await waitForOutput(lastFrame, 'Popup slash ditutup');
    expect(stripAnsi(lastFrame() ?? '')).not.toContain('COMMANDS (/)');

    // 4. Type `/help` and press Enter -> opens centered OpenCode `/help` popup modal
    stdin.write('/help');
    await waitForOutput(lastFrame, 'COMMANDS · /help');
    stdin.write('\r');
    const helpModal = await waitForOutput(lastFrame, 'OXE HELP & COMMANDS');
    expect(helpModal).toContain('[Semua]');
    expect(helpModal).toContain('Commands');
    expect(helpModal).toContain('Shortcuts');
    expect(helpModal).toContain('Ctrl+X tutup');
    expect(helpModal).not.toMatch(/Ctrl\+(?!\w)/);

    // 5. Switch tab with Right arrow (`→` -> Commands -> Shortcuts)
    stdin.write('\x1b[C');
    await waitForOutput(lastFrame, 'OXE COMMANDS');
    stdin.write('\x1b[C');
    const scModal = await waitForOutput(lastFrame, 'OXE SHORTCUTS');
    expect(scModal).toContain('Ctrl+X');
    expect(scModal).toContain('Ctrl+L');
    expect(scModal).toContain('Ctrl+V');

    // 6. Scroll down inside Shortcuts popup with Down arrow
    stdin.write('\x1b[B');
    await waitForOutput(lastFrame, '2/');

    // 7. Close `/help` modal cleanly with Ctrl+X (`\x18`)
    stdin.write('\x18');
    await waitForOutput(lastFrame, 'Popup ditutup (Ctrl+X)');
    expect(stripAnsi(lastFrame() ?? '')).not.toContain('OXE SHORTCUTS');

    // 8. Re-open `/help`, type `hello` to live-filter, press Enter -> executes `hello`!
    stdin.write('/help');
    await waitForOutput(lastFrame, 'COMMANDS · /help');
    stdin.write('\r');
    await waitForOutput(lastFrame, 'OXE HELP & COMMANDS');
    stdin.write('hello');
    await waitForOutput(lastFrame, 'Say hello');
    stdin.write('\r');
    await waitForOutput(lastFrame, '"cmd": "hello"');
    await waitForOutput(lastFrame, '"status": "ok"');
    expect(stripAnsi(lastFrame() ?? '')).not.toContain('OXE HELP & COMMANDS');

    unmount();
  });

  it('opens `/git` popup tab and executes auto-stage `commit` + direct `git` passthrough inside a repo without oxe.config.json', async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxe-tui-git-'));
    try {
      execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.name', 'OXE TUI'], { cwd: repoDir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'tui@oxe.local'], {
        cwd: repoDir,
        stdio: 'ignore',
      });
      fs.writeFileSync(path.join(repoDir, 'notes.txt'), 'hello from tui\n', 'utf8');

      // Intentionally omit `config` to verify Git works even without `oxe.config.json`!
      const ctx = createTestContext({ cwd: repoDir, config: undefined, configPath: undefined });
      const { stdin, lastFrame, unmount } = render(
        <OxeApp context={ctx} dimensions={{ columns: 124, rows: 28 }} />,
      );

      await delay();
      // 1. Open dedicated `/git` popup modal via slash command
      stdin.write('/git');
      await waitForOutput(lastFrame, 'COMMANDS · /git');
      stdin.write('\r');
      const gitModal = await waitForOutput(lastFrame, 'OXE GIT COMMANDS');
      expect(gitModal).toContain('[Git]');
      expect(gitModal).toContain('commit');
      expect(gitModal).toContain('ship');
      stdin.write('\x18'); // Ctrl+X close
      await waitForOutput(lastFrame, 'Popup ditutup (Ctrl+X)');

      // 2. Run `commit "feat: from tui"` directly WITHOUT `add` first!
      stdin.write('commit "feat: from tui"');
      await delay();
      stdin.write('\r');
      await waitForOutput(lastFrame, 'commit "feat: from tui"');
      await waitForOutput(lastFrame, '"status": "ok", "exit": 0');
      await waitForOutput(lastFrame, '│ idle');

      const lastMsg = execFileSync('git', ['log', '-1', '--pretty=%s'], {
        cwd: repoDir,
        encoding: 'utf8',
      }).trim();
      expect(lastMsg).toBe('feat: from tui');

      // 3. Run direct native `git status -sb` inside TUI (without `oxe` or `native`)
      stdin.write('git status -sb');
      await delay();
      stdin.write('\r');
      await waitForOutput(lastFrame, '"cmd": "git status -sb"');
      await waitForOutput(lastFrame, 'LOG { } 3 log');
      await waitForOutput(lastFrame, '│ idle');

      // Expand the `git status -sb` log block and verify branch `## main` is visible
      stdin.write('\x0b'); // Ctrl+K focus Log
      await waitForOutput(lastFrame, '● FOKUS');
      stdin.write('\r'); // Enter expand
      await waitForOutput(lastFrame, '## main');

      unmount();
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
