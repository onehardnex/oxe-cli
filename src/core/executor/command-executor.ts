import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { constants as osConstants } from 'node:os';
import path from 'node:path';
import type { Logger } from '../../logger/index.js';
import {
  OxeError,
  OxeErrorCode,
  createPermissionDeniedError,
  createRuntimeNotFoundError,
} from '../errors/index.js';
import type { ExecutionSpec } from '../translator/index.js';
import type {
  ExecuteOptions,
  ExecutionHandle,
  ExecutionResult,
  ProcessStatus,
} from './types.js';

const DEFAULT_KILL_TIMEOUT_MS = 5000;
const DEFAULT_MAX_CAPTURE_BYTES = 5 * 1024 * 1024; // 5 MB

function signalToExitCode(signal: NodeJS.Signals | null, fallback = 130): number {
  if (!signal) {
    return fallback;
  }
  const signalsMap = osConstants.signals as Record<string, number | undefined>;
  const code = signalsMap[signal];
  if (typeof code === 'number') {
    return 128 + code;
  }
  return fallback;
}

function validateSpecBeforeSpawn(spec: ExecutionSpec, cwd: string): void {
  if (spec.executable.trim().length === 0 || spec.executable.includes('\0')) {
    throw new OxeError({
      code: OxeErrorCode.INVALID_ARGUMENTS,
      message: 'Execution specification contains an invalid executable.',
    });
  }

  for (const arg of spec.args) {
    if (arg.includes('\0')) {
      throw new OxeError({
        code: OxeErrorCode.INVALID_ARGUMENTS,
        message: 'Execution specification contains an argument with null bytes.',
      });
    }
  }

  // Distinguish missing cwd from missing executable (Node emits ENOENT for both).
  let stat: fs.Stats;
  try {
    stat = fs.statSync(cwd);
  } catch {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Working directory does not exist: ${cwd}`,
      hint: 'Verify the path passed to "--cwd" or defined in oxe.config.json.',
      details: { cwd },
    });
  }

  if (!stat.isDirectory()) {
    throw new OxeError({
      code: OxeErrorCode.CONFIGURATION_INVALID,
      message: `Working directory path is not a directory: ${cwd}`,
      details: { cwd },
    });
  }
}

function createCappedBuffer(maxBytes: number): {
  append(chunk: Buffer): void;
  toString(): string;
  isTruncated(): boolean;
} {
  const parts: Buffer[] = [];
  let totalBytes = 0;
  let truncated = false;

  return {
    append(chunk: Buffer) {
      if (maxBytes <= 0) {
        if (chunk.length > 0) {
          truncated = true;
        }
        return;
      }
      if (totalBytes >= maxBytes) {
        truncated = true;
        return;
      }
      const remaining = maxBytes - totalBytes;
      if (chunk.length <= remaining) {
        parts.push(chunk);
        totalBytes += chunk.length;
      } else {
        parts.push(chunk.subarray(0, remaining));
        totalBytes = maxBytes;
        truncated = true;
      }
    },
    toString() {
      return Buffer.concat(parts).toString('utf8');
    },
    isTruncated() {
      return truncated;
    },
  };
}

export interface CommandExecutorOptions {
  logger?: Logger;
  defaultKillTimeoutMs?: number;
  defaultMaxCaptureBytes?: number;
}

/**
 * Executes a pre-translated `ExecutionSpec` as a native child process (PRD Section 3.2.G).
 *
 * Security & Architecture invariants:
 * - Contains ZERO command translation logic.
 * - ALWAYS spawns with `shell: false` using separated `executable` and `args` (PRD Section 11).
 * - Preserves exact native exit codes and signals.
 * - Streams stdout and stderr in real time without blocking the event loop / TUI.
 * - Supports graceful cancellation with `AbortSignal` and `ExecutionHandle.cancel()`.
 * - Never exposes environment variable values in logs.
 */
export class CommandExecutor {
  private readonly logger?: Logger;
  private readonly defaultKillTimeoutMs: number;
  private readonly defaultMaxCaptureBytes: number;

  constructor(options: CommandExecutorOptions = {}) {
    this.logger = options.logger;
    this.defaultKillTimeoutMs = options.defaultKillTimeoutMs ?? DEFAULT_KILL_TIMEOUT_MS;
    this.defaultMaxCaptureBytes = options.defaultMaxCaptureBytes ?? DEFAULT_MAX_CAPTURE_BYTES;
  }

  /**
   * Starts execution and returns a live `ExecutionHandle` for process monitoring and cancellation.
   */
  public start(spec: ExecutionSpec, options: ExecuteOptions = {}): ExecutionHandle {
    let status: ProcessStatus = 'pending';
    let child: ChildProcess | undefined;
    let pid: number | undefined;
    let cancelRequested = false;
    let pendingCancelSignal: NodeJS.Signals = 'SIGTERM';
    let killTimer: NodeJS.Timeout | undefined;

    const killTimeoutMs = options.killTimeoutMs ?? this.defaultKillTimeoutMs;

    const clearKillTimer = (): void => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = undefined;
      }
    };

    const terminateChild = (signal: NodeJS.Signals): void => {
      if (!child || child.exitCode !== null || child.signalCode !== null) {
        return;
      }

      try {
        child.kill(signal);
      } catch {
        // Process may already have exited between check and signal delivery.
        return;
      }

      if (signal !== 'SIGKILL' && !killTimer && killTimeoutMs > 0) {
        killTimer = setTimeout(() => {
          if (child && child.exitCode === null && child.signalCode === null) {
            this.logger?.warn('Process did not exit after termination signal; escalating to SIGKILL.', {
              pid: child.pid,
              command: spec.displayCommand,
            });
            try {
              child.kill('SIGKILL');
            } catch {
              // Ignore if already dead.
            }
          }
        }, killTimeoutMs);
        killTimer.unref();
      }
    };

    const cancel = (signal: NodeJS.Signals = 'SIGTERM'): void => {
      if (status === 'completed' || status === 'failed' || status === 'cancelled' || status === 'error') {
        return;
      }
      cancelRequested = true;
      pendingCancelSignal = signal;
      terminateChild(signal);
    };

    const kill = (): void => {
      cancel('SIGKILL');
    };

    const result = this.runProcess(spec, options, {
      setStatus: (next) => {
        status = next;
      },
      setChild: (proc) => {
        child = proc;
        pid = proc.pid;
      },
      isCancelled: () => cancelRequested,
      getCancelSignal: () => pendingCancelSignal,
      requestCancel: cancel,
      clearKillTimer,
    });

    return {
      spec,
      getPid: () => pid,
      getStatus: () => status,
      cancel,
      kill,
      result,
    };
  }

  /**
   * Convenience wrapper around `start(spec, options).result`.
   */
  public execute(spec: ExecutionSpec, options: ExecuteOptions = {}): Promise<ExecutionResult> {
    return this.start(spec, options).result;
  }

  private async runProcess(
    spec: ExecutionSpec,
    options: ExecuteOptions,
    hooks: {
      setStatus: (status: ProcessStatus) => void;
      setChild: (child: ChildProcess) => void;
      isCancelled: () => boolean;
      getCancelSignal: () => NodeJS.Signals;
      requestCancel: (signal?: NodeJS.Signals) => void;
      clearKillTimer: () => void;
    },
  ): Promise<ExecutionResult> {
    const startTime = Date.now();
    const cwd = path.resolve(options.cwd ?? spec.cwd);

    try {
      validateSpecBeforeSpawn(spec, cwd);
    } catch (error) {
      hooks.setStatus('error');
      throw error;
    }

    // Honor pre-aborted AbortSignal before spawning
    if (options.signal?.aborted || hooks.isCancelled()) {
      hooks.setStatus('cancelled');
      const cancelledResult: ExecutionResult = {
        spec,
        status: 'cancelled',
        exitCode: 130,
        signal: null,
        stdout: '',
        stderr: '',
        stdoutTruncated: false,
        stderrTruncated: false,
        cancelled: true,
        durationMs: Date.now() - startTime,
      };
      this.logger?.processEvent(`Execution cancelled before start: ${spec.displayCommand}`);
      options.onExit?.(cancelledResult);
      return cancelledResult;
    }

    // Enforce fail-closed confirmation gate when requested by configuration (PRD Section 11)
    if (spec.requiresConfirmation && !options.skipConfirmation) {
      if (!options.onConfirm) {
        hooks.setStatus('error');
        throw new OxeError({
          code: OxeErrorCode.PERMISSION_DENIED,
          message: `Execution of "${spec.displayCommand}" requires explicit confirmation.`,
          hint: 'Pass "--yes" to confirm non-interactively or supply an onConfirm handler.',
          details: { command: spec.displayCommand, oxeCommand: spec.oxeCommand },
        });
      }

      hooks.setStatus('confirming');
      const confirmed = await options.onConfirm(spec);
      if (!confirmed || options.signal?.aborted || hooks.isCancelled()) {
        hooks.setStatus('cancelled');
        const declinedResult: ExecutionResult = {
          spec,
          status: 'cancelled',
          exitCode: 130,
          signal: null,
          stdout: '',
          stderr: '',
          stdoutTruncated: false,
          stderrTruncated: false,
          cancelled: true,
          durationMs: Date.now() - startTime,
        };
        this.logger?.processEvent(`Execution declined by user: ${spec.displayCommand}`);
        options.onExit?.(declinedResult);
        return declinedResult;
      }
    }

    const stdioMode = options.stdio ?? 'pipe';
    const captureOutput = stdioMode === 'pipe' && options.captureOutput !== false;
    const maxCaptureBytes = options.maxCaptureBytes ?? this.defaultMaxCaptureBytes;

    const stdoutBuffer = createCappedBuffer(maxCaptureBytes);
    const stderrBuffer = createCappedBuffer(maxCaptureBytes);

    // Layer environment safely without logging any env keys or values
    const mergedEnv: NodeJS.ProcessEnv = {
      ...process.env,
      ...(spec.env ?? {}),
      ...(options.env ?? {}),
    };

    const customEnvCount =
      Object.keys(spec.env ?? {}).length + Object.keys(options.env ?? {}).length;

    this.logger?.processEvent(`Spawning: ${spec.displayCommand}`, {
      cwd,
      source: spec.source,
      ...(spec.adapterId ? { adapterId: spec.adapterId } : {}),
      ...(customEnvCount > 0 ? { customEnvCount } : {}),
    });

    return await new Promise<ExecutionResult>((resolve, reject) => {
      let settled = false;

      const abortHandler = (): void => {
        hooks.requestCancel('SIGTERM');
      };

      const cleanup = (): void => {
        hooks.clearKillTimer();
        options.signal?.removeEventListener('abort', abortHandler);
      };

      const child = spawn(spec.executable, [...spec.args], {
        cwd,
        env: mergedEnv,
        shell: false, // STRICT SECURITY REQUIREMENT (PRD Section 11)
        stdio: stdioMode === 'inherit' ? 'inherit' : ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      hooks.setChild(child);
      hooks.setStatus('running');

      if (options.signal) {
        if (options.signal.aborted) {
          hooks.requestCancel('SIGTERM');
        } else {
          options.signal.addEventListener('abort', abortHandler, { once: true });
        }
      }

      if (hooks.isCancelled()) {
        hooks.requestCancel(hooks.getCancelSignal());
      }

      child.on('spawn', () => {
        this.logger?.debug(`Process started (pid=${child.pid ?? 'unknown'})`, {
          command: spec.displayCommand,
        });
        options.onSpawn?.({ pid: child.pid, spec });
      });

      if (stdioMode === 'pipe') {
        child.stdout?.on('data', (chunk: Buffer) => {
          if (captureOutput) {
            stdoutBuffer.append(chunk);
          }
          const text = chunk.toString('utf8');
          this.logger?.output('stdout', text);
          options.onStdout?.(text);
        });

        child.stderr?.on('data', (chunk: Buffer) => {
          if (captureOutput) {
            stderrBuffer.append(chunk);
          }
          const text = chunk.toString('utf8');
          this.logger?.output('stderr', text);
          options.onStderr?.(text);
        });
      }

      child.on('error', (err: NodeJS.ErrnoException) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        hooks.setStatus('error');

        let oxeError: OxeError;
        if (err.code === 'ENOENT') {
          const runtimeName =
            typeof spec.metadata.adapterName === 'string'
              ? spec.metadata.adapterName
              : undefined;
          oxeError = createRuntimeNotFoundError(spec.executable, runtimeName);
        } else if (err.code === 'EACCES' || err.code === 'EPERM') {
          oxeError = createPermissionDeniedError(spec.executable, err);
        } else {
          oxeError = new OxeError({
            code: OxeErrorCode.NATIVE_PROCESS_FAILED,
            message: `Failed to spawn executable "${spec.executable}": ${err.message}`,
            details: {
              executable: spec.executable,
              errnoCode: err.code,
            },
            cause: err,
          });
        }

        this.logger?.error(oxeError.message, { code: oxeError.code });
        reject(oxeError);
      });

      child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();

        const durationMs = Date.now() - startTime;
        const wasCancelled = hooks.isCancelled();
        const exitCode =
          code !== null ? code : signalToExitCode(signal, wasCancelled ? 130 : 1);

        const finalStatus: ExecutionResult['status'] = wasCancelled
          ? 'cancelled'
          : exitCode === 0
            ? 'completed'
            : 'failed';

        hooks.setStatus(finalStatus);

        const executionResult: ExecutionResult = {
          spec,
          status: finalStatus,
          pid: child.pid,
          exitCode,
          signal,
          stdout: captureOutput ? stdoutBuffer.toString() : '',
          stderr: captureOutput ? stderrBuffer.toString() : '',
          stdoutTruncated: captureOutput ? stdoutBuffer.isTruncated() : false,
          stderrTruncated: captureOutput ? stderrBuffer.isTruncated() : false,
          cancelled: wasCancelled,
          durationMs,
        };

        this.logger?.processEvent(
          `Process exited (status=${finalStatus}, exitCode=${exitCode}${signal ? `, signal=${signal}` : ''}, duration=${durationMs}ms)`,
          { command: spec.displayCommand, exitCode, status: finalStatus },
        );

        options.onExit?.(executionResult);
        resolve(executionResult);
      });
    });
  }
}
