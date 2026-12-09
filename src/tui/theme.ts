import type { TuiShortcutDescriptor } from './types.js';

/**
 * OXE CLI visual identity palette — OpenCode-inspired modern dark terminal aesthetic
 * with blue `OXE` + white `CLI` solid block logo, left-accent borderless log gutter,
 * elevated solid command-input slab, floating slash-command/help popups, and crisp
 * cyan/violet/amber accent highlights.
 */
export const oxeTheme = {
  logoOxeTop: '#60a5fa',  // Vivid bright blue for upper rows of solid `OXE`
  logoOxe: '#3b82f6',     // Solid rich electric blue for `OXE`
  logoCli: '#ffffff',     // Crisp pure white for `CLI`
  brand: '#22d3ee',       // Electric cyan for active focus accents & prompt
  brandSoft: '#67e8f9',   // Soft cyan for command names & glowing highlights
  brandMid: '#06b6d4',    // Mid cyan for OpenCode bouncing loader tail
  brandDark: '#0e7490',   // Deep cyan for outer loader glow
  accent: '#a78bfa',      // Violet accent for native commands & 1-line scroll mode
  git: '#fb923c',         // Vibrant Git orange accent for built-in Git commands & tab
  lock: '#fbbf24',        // Amber/gold indicator for locked `{}` log blocks (`Ctrl+L`)
  success: '#34d399',     // Emerald for exit 0 / connected status / live log bar
  warning: '#fbbf24',     // Amber for warnings, disconnected notice & confirmation prompts
  danger: '#fb7185',      // Rose for stderr & [OXE ERROR]
  info: '#60a5fa',        // Sky blue for informational notices & numeric values
  text: '#e2e8f0',        // Primary foreground
  muted: '#94a3b8',       // Secondary metadata labels
  dim: '#64748b',         // Subtle separators / ghost completion text
  border: '#334155',      // Default panel border
  borderActive: '#22d3ee',// Focused accent color (input cmd or log)
  borderWarn: '#fbbf24',  // Confirmation accent color
  keyBg: '#1e293b',       // Keycap background feel
  // Elevated surface block backgrounds (no rectangular border boxes)
  inputBgFocused: '#1f2937',  // Slightly lighter solid slate block when typing
  inputBgIdle: '#161d29',     // Calm subtle dark slate block when Log is focused
  inputBgDisabled: '#1a2230', // Elevated muted block while command is running
  inputBarIdle: '#475569',    // Muted left accent bar when unfocused
  confirmBg: '#292014',       // Subtle warm dark amber slab for inline confirmation
  logLineIdle: '#334155',     // Default vertical left side-line for Log panel
  logLineSubtle: '#1e293b',   // Softer tail side-line for empty rows below logs
  // Floating OpenCode-style popup overlay surfaces (fully opaque cell-padded blocks)
  popupBg: '#171f2e',         // Elevated deep slate modal surface
  popupHeaderBg: '#1f2b3f',   // Slightly brighter popup header bar
  popupFooterBg: '#111827',   // Calm deeper footer strip inside popup
  popupRowActiveBg: '#28374d',// Highlighted active/selected item row background
  popupSearchBg: '#131b29',   // Subtle recessed search input bar inside modal
  popupDivider: '#2d3b52',    // Crisp subtle horizontal divider rule
  popupScrollTrack: '#2d3b52',// Subtle vertical scrollbar track
} as const;

export const DEFAULT_TUI_SHORTCUTS: readonly TuiShortcutDescriptor[] = [
  { key: '/', label: 'Popup Menu', action: 'popup' },
  { key: 'Ctrl+X', label: 'Close Popup', action: 'popup' },
  { key: 'Enter', label: 'Run', action: 'execute' },
  { key: 'Ctrl+K', label: 'Log/Cmd', action: 'focus' },
  { key: 'Ctrl+L', label: 'Lock', action: 'lock' },
  { key: 'Ctrl+V', label: 'Scroll 1L', action: 'lineScroll' },
  { key: 'Ctrl+Shift++', label: 'New Tab', action: 'newTab' },
  { key: 'Ctrl+Shift+1..9', label: 'Switch Tab', action: 'switchTab' },
  { key: 'Ctrl+Shift+T', label: 'Log/Term', action: 'toggleView' },
  { key: 'Ctrl+C', label: 'Cancel', action: 'cancel' },
  { key: '↑/↓', label: 'Nav/Scroll', action: 'history' },
  { key: 'Tab', label: 'Complete', action: 'complete' },
  { key: 'Ctrl+D', label: 'Exit', action: 'exit' },
];

export const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const;
