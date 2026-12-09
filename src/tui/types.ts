import type { ProjectConfigManager } from '../config/index.js';
import type { CommandExecutor, ProcessStatus } from '../core/executor/index.js';
import type { CommandParser } from '../core/parser/index.js';
import type { AdapterRegistry } from '../core/registry/index.js';
import type { ExecutionSpec, TranslationEngine } from '../core/translator/index.js';
import type { OxeConfig } from '../core/types/index.js';
import type {
  DetectedRuntimeCandidate,
  FrameworkDetectionResult,
  LiveRuntimeVersionInfo,
  ProjectRuntimeDetector,
} from '../detection/index.js';
import type { Logger } from '../logger/index.js';

export type TuiFocusPane = 'input' | 'log' | 'terminal';

export type TuiScrollMode = 'block' | 'line';

export type TuiPopupKind = 'help' | 'commands' | 'shortcuts' | 'git' | 'terminal';

export type { TerminalTab, TerminalTabStatus, TuiViewMode } from './terminal/types.js';

export type LogBlockStatus =
  | 'ready'
  | 'confirming'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'error';

export type LogOutputStream = 'stdout' | 'stderr' | 'info' | 'warn' | 'error' | 'success' | 'system';

export interface LogOutputItem {
  stream: LogOutputStream;
  text: string;
}

/**
 * Structured, collapsible `{}` log entry rendered inside `LogPanel`.
 */
export interface LogBlock {
  id: number;
  timestamp: string;
  kind: 'system' | 'internal' | 'runtime' | 'native' | 'error';
  cmd: string;
  nativeCommand?: string;
  source?: string;
  cwd?: string;
  status: LogBlockStatus;
  exitCode?: number;
  durationMs?: number;
  summary?: string;
  output: LogOutputItem[];
}

export type OutputLineKind =
  | 'banner'
  | 'system'
  | 'command'
  | 'translation'
  | 'stdout'
  | 'stderr'
  | 'success'
  | 'warn'
  | 'error'
  | 'info';

export interface OutputLine {
  id: number;
  timestamp: string;
  kind: OutputLineKind;
  text: string;
}

export interface ActiveProcessState {
  oxeCommand: string;
  displayCommand: string;
  executable: string;
  adapterId?: string;
  source: ExecutionSpec['source'];
  pid?: number;
  status: ProcessStatus;
  startedAt: number;
  elapsedMs: number;
}

export interface PendingConfirmationState {
  spec: ExecutionSpec;
  resolve: (approved: boolean) => void;
}

export interface TuiShortcutDescriptor {
  key: string;
  label: string;
  action:
    | 'execute'
    | 'focus'
    | 'lock'
    | 'lineScroll'
    | 'popup'
    | 'cancel'
    | 'clear'
    | 'history'
    | 'complete'
    | 'exit'
    | 'scroll'
    | 'newTab'
    | 'switchTab'
    | 'closeTab'
    | 'toggleView'
    | 'cycleTab';
}

export interface TuiLaunchContext {
  cwd: string;
  config?: OxeConfig;
  configPath?: string;
  runtimeOverride?: string;
  parser: CommandParser;
  registry: AdapterRegistry;
  translator: TranslationEngine;
  executor: CommandExecutor;
  configManager: ProjectConfigManager;
  detector: ProjectRuntimeDetector;
  logger: Logger;
  stdout: { write(chunk: string): unknown };
  stderr?: { write(chunk: string): unknown };
  isTTY?: boolean;
  /** Pre-detected runtime candidates (optional; auto-computed if omitted). */
  initialDetections?: DetectedRuntimeCandidate[];
  /** Pre-detected framework info (optional; auto-computed if omitted). */
  initialFramework?: FrameworkDetectionResult;
  /** Pre-probed runtime & package manager versions (optional; probed async if omitted). */
  initialRuntimeVersion?: LiveRuntimeVersionInfo;
  /** Skip async runtime version binary probing (useful in fast deterministic tests). */
  skipVersionProbe?: boolean;
  /** Custom shortcut labels/overrides for future extensibility (PRD Section 7.3). */
  shortcuts?: readonly TuiShortcutDescriptor[];
}
