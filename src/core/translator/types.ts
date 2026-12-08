import type { AdapterRuntimeOptions } from '../adapter/index.js';
import type { ParsedNativeCommand, ParsedRuntimeCommand } from '../parser/index.js';
import type { OxeConfig } from '../types/index.js';

export type TranslationSource = 'project' | 'builtin' | 'adapter-default' | 'native';

export interface TranslationRequest {
  /** Parsed runtime or native command from `CommandParser`. */
  parsedCommand: ParsedRuntimeCommand | ParsedNativeCommand;
  /** Working directory (also acts as the security boundary for relative mapping `cwd` unless `projectRoot` is set). */
  cwd: string;
  /** Optional project root used for path-traversal checks (defaults to `cwd`). */
  projectRoot?: string;
  /** Loaded and validated `oxe.config.json`, if present. */
  config?: OxeConfig;
  /** Explicit runtime adapter ID override (takes precedence over config and global flag). */
  runtimeOverride?: string;
  /** Optional runtime options override (e.g. packageManager or executable). */
  runtimeOptionsOverride?: AdapterRuntimeOptions;
}

/**
 * Immutable execution specification emitted by `TranslationEngine`
 * and consumed by `CommandExecutor`.
 */
export interface ExecutionSpec {
  /** Native binary/executable to spawn (never executed via shell). */
  readonly executable: string;
  /** Ordered argument array passed directly to `child_process.spawn`. */
  readonly args: readonly string[];
  /** Absolute working directory where the process will run. */
  readonly cwd: string;
  /** Optional command-scoped environment variable overrides. */
  readonly env?: Readonly<Record<string, string>>;
  /** Which layer produced this translation (PRD Section 5.1). */
  readonly source: TranslationSource;
  /** Canonical adapter ID used (undefined for `oxe native` passthrough). */
  readonly adapterId?: string;
  /** Original OXE command token (or `"native"`). */
  readonly oxeCommand: string;
  /** Original user-supplied arguments prior to adapter transformation. */
  readonly originalArgs: readonly string[];
  /** Whether execution requires user confirmation prior to spawning (PRD Section 11). */
  readonly requiresConfirmation: boolean;
  /** Safe, human-readable representation for display/logging (NEVER sent to a shell). */
  readonly displayCommand: string;
  /** Additional execution metadata for logging, debugging, and TUI inspection. */
  readonly metadata: Readonly<Record<string, unknown>>;
}
