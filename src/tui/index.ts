import { launchTui } from './launcher.js';

export { launchTui };
export { OxeApp, type OxeAppProps } from './app.js';
export { Badge, type BadgeProps, type BadgeTone } from './components/Badge.js';
export {
  ConfirmationPrompt,
  type ConfirmationPromptProps,
} from './components/ConfirmationPrompt.js';
export {
  OpenCodeLoader,
  computeBounceTrack,
  type BounceCell,
  type OpenCodeLoaderProps,
} from './components/OpenCodeLoader.js';
export {
  FrameworkDetectorBar,
  type FrameworkDetectorBarProps,
} from './components/FrameworkDetectorBar.js';
export {
  TerminalTooSmall,
  type TerminalTooSmallProps,
} from './components/TerminalTooSmall.js';
export { TerminalTabBar, type TerminalTabBarProps } from './components/TerminalTabBar.js';
export { TerminalPanel, getTerminalInnerWidth, getTerminalVisibleCapacity, type TerminalPanelProps } from './panels/TerminalPanel.js';
export { useTerminalTabs, type UseTerminalTabsResult } from './hooks/useTerminalTabs.js';
export { ShellSession, resolveShellExecutable, isShellAvailable, hasNodePtySupport, type ShellSessionOptions, type ShellSessionEvents } from './terminal/shell-session.js';
export * from './terminal/types.js';
export * from './terminal/manager.js';
export {
  PopupModal,
  type PopupModalProps,
  type PopupTabOption,
} from './components/PopupModal.js';
export { VersionDirBar, type VersionDirBarProps } from './panels/VersionDirBar.js';
export { Header, type HeaderProps } from './panels/Header.js';
export {
  LogPanel,
  computeLogViewportStart,
  getLogInnerWidth,
  getLogVisibleCapacity,
  type LogPanelProps,
} from './panels/LogPanel.js';
export { OutputPanel, type OutputPanelProps } from './panels/OutputPanel.js';
export { InfoPanel, type InfoPanelProps } from './panels/InfoPanel.js';
export { CommandInput, type CommandInputProps } from './panels/CommandInput.js';
export { StatusBar, type StatusBarProps } from './panels/StatusBar.js';
export {
  useCommandHistory,
  createHistoryState,
  pushHistoryEntry,
  navigateHistoryUp,
  navigateHistoryDown,
  type CommandHistoryState,
} from './hooks/useCommandHistory.js';
export {
  useProcessRunner,
  type ProcessRunnerCallbacks,
  type UseProcessRunnerResult,
} from './hooks/useProcessRunner.js';
export {
  buildCompletionCatalog,
  computeCommandCompletion,
  BUILTIN_TUI_COMMANDS,
  BUILTIN_GIT_COMPLETIONS,
  type CompletionCandidate,
  type CompletionResult,
} from './utils/completion.js';
export {
  BUILTIN_SLASH_COMMANDS,
  BUILTIN_GIT_SLASH_ITEMS,
  TUI_SHORTCUT_ITEMS,
  buildSlashCommandCatalog,
  computePopupScrollbar,
  computePopupViewportStart,
  filterSlashItems,
  flattenPopupRows,
  resolveDirectSlashInput,
  type FlattenedPopupRow,
  type PopupItemCategory,
  type SlashCommandAction,
  type SlashCommandItem,
} from './utils/slash-commands.js';
export {
  getResponsiveFigletBanner,
  type FigletBannerResult,
  type FigletSplitRow,
} from './utils/figlet-banner.js';
export {
  codePointWidth,
  hasAnsiSgr,
  sanitizeTerminalLine,
  stripAnsi,
  truncateAnsi,
  visibleWidth,
} from './utils/ansi.js';
export {
  computeLineDiffPatch,
  createLineDiffStdout,
  extractFrameLines,
  type LineDiffStdout,
} from './utils/diff-stdout.js';
export {
  TUI_MIN_COLUMNS,
  TUI_MIN_ROWS,
  checkTerminalSize,
  detectLayoutMode,
  computeLayoutGeometry,
  type TerminalSizeCheck,
  type TuiLayoutGeometry,
  type TuiLayoutMode,
} from './utils/layout.js';
export {
  flattenLogBlocks,
  type RenderedLogRow,
  type RenderedLogRowTone,
} from './utils/log-blocks.js';
export {
  StreamLineAccumulator,
  fitHintChips,
  formatClockTime,
  formatDuration,
  shortenPath,
  sliceTailVisible,
  truncateText,
} from './utils/format.js';
export { DEFAULT_TUI_SHORTCUTS, SPINNER_FRAMES, oxeTheme } from './theme.js';
export type {
  ActiveProcessState,
  LogBlock,
  LogBlockStatus,
  LogOutputItem,
  LogOutputStream,
  OutputLine,
  OutputLineKind,
  PendingConfirmationState,
  TuiFocusPane,
  TuiLaunchContext,
  TuiPopupKind,
  TuiScrollMode,
  TuiShortcutDescriptor,
} from './types.js';

