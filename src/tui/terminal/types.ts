/**
 * Integrated Terminal types — multi-tab shell sessions (max 9 tabs).
 *
 * Each tab owns an independent shell process (bash/sh on Unix, cmd.exe on Windows)
 * so users can run `npm run dev`, `php artisan serve`, `git`, `composer`, etc.
 * concurrently in different tabs while the structured Log Inspector keeps working.
 */

export const MAX_TERMINAL_TABS = 9;

export type TerminalTabStatus = 'idle' | 'running' | 'exited' | 'error';

export type TuiViewMode = 'log' | 'terminal';

export interface TerminalTab {
  /** 1-based tab number (1..9) — matches Ctrl+Shift+<number> shortcuts. */
  id: number;
  /** Human-readable title (e.g. "Terminal 1", "npm dev", "php serve"). */
  title: string;
  cwd: string;
  status: TerminalTabStatus;
  pid?: number;
  startedAt?: number;
  exitCode?: number;
  /** Raw terminal output lines (ANSI preserved, capped at 1000 lines). */
  outputLines: string[];
  /** Scroll offset from bottom (0 = pinned to latest output). */
  scrollOffset: number;
  /** Last command typed in this tab (for title/status display). */
  lastCommand?: string;
  /** Shell executable used for this tab (e.g. "bash", "sh", "cmd.exe"). */
  shell?: string;
}

export interface TerminalTabSummary {
  id: number;
  title: string;
  status: TerminalTabStatus;
  pid?: number;
  isActive: boolean;
  lastCommand?: string;
  exitCode?: number;
}

/** Keybinding descriptor for terminal tabs (shown in /shortcuts & /help). */
export interface TerminalShortcut {
  key: string;
  label: string;
  action: string;
}

export const TERMINAL_SHORTCUTS: readonly TerminalShortcut[] = [
  { key: 'Ctrl+Shift++', label: 'New tab', action: 'newTab' },
  { key: 'Ctrl+Shift+1..9', label: 'Switch tab', action: 'switchTab' },
  { key: 'Ctrl+Shift+W', label: 'Close tab', action: 'closeTab' },
  { key: 'Ctrl+Shift+T', label: 'Toggle Log/Terminal', action: 'toggleView' },
  { key: 'Ctrl+Shift+←/→', label: 'Prev/Next tab', action: 'cycleTab' },
] as const;
