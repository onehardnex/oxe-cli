import type { ExecutionSpec } from '../translator/index.js';

export type ProcessStatus =
  | 'pending'
  | 'confirming'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'error';

export type StdioMode = 'pipe' | 'inherit';

export interface ExecuteOptions {
  /** Override working directory (defaults to `spec.cwd`). */
  cwd?: string;
  /** Additional environment variables merged onto `process.env` and `spec.env`. Never logged. */
  env?: Record<string, string>;
  /** Set `'inherit'` for interactive terminal pass-through, `'pipe'` for streaming/TUI (default: `'pipe'`). */
  stdio?: StdioMode;
  /** Capture stdout/stderr strings inside `ExecutionResult` when `stdio === 'pipe'` (default: `true`). */
  captureOutput?: boolean;
  /** Max captured bytes per stream before truncating buffered result strings (default: 5 MB). */
  maxCaptureBytes?: number;
  /** AbortSignal for cooperative process cancellation. */
  signal?: AbortSignal;
  /** Delay (ms) between initial termination signal and forced SIGKILL escalation (default: 5000). */
  killTimeoutMs?: number;
  /** Skip confirmation prompt even when `spec.requiresConfirmation` is true (e.g. `--yes`). */
  skipConfirmation?: boolean;
  /** Confirmation callback invoked when `spec.requiresConfirmation` is true. */
  onConfirm?: (spec: ExecutionSpec) => Promise<boolean> | boolean;
  /** Lifecycle & streaming callbacks. */
  onSpawn?: (info: { pid: number | undefined; spec: ExecutionSpec }) => void;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  onExit?: (result: ExecutionResult) => void;
}

export interface ExecutionResult {
  readonly spec: ExecutionSpec;
  readonly status: Extract<ProcessStatus, 'completed' | 'failed' | 'cancelled'>;
  readonly pid?: number;
  /** Native process exit code (or POSIX `128 + signal` when terminated by signal). */
  readonly exitCode: number;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly stdoutTruncated: boolean;
  readonly stderrTruncated: boolean;
  readonly cancelled: boolean;
  readonly durationMs: number;
}

export interface ExecutionHandle {
  readonly spec: ExecutionSpec;
  getPid(): number | undefined;
  getStatus(): ProcessStatus;
  /** Requests graceful termination, escalating to SIGKILL after `killTimeoutMs`. */
  cancel(signal?: NodeJS.Signals): void;
  /** Immediately sends SIGKILL to the running child process. */
  kill(): void;
  readonly result: Promise<ExecutionResult>;
}
