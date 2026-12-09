import { Box, Text } from 'ink';
import { memo } from 'react';
import { oxeTheme } from '../theme.js';
import type { TerminalTab } from '../terminal/types.js';
import { truncateAnsi, visibleWidth } from '../utils/ansi.js';
import { fitHintChips, truncateText } from '../utils/format.js';

export interface TerminalPanelProps {
  tab: TerminalTab | undefined;
  width: number;
  height: number;
  isFocused: boolean;
  /** 0 = pinned to bottom (live). >0 = scrolled up N lines. */
  scrollOffset: number;
}

export function getTerminalInnerWidth(panelWidth: number): number {
  return Math.max(16, panelWidth - 3);
}

export function getTerminalVisibleCapacity(panelHeight: number): number {
  return Math.max(1, panelHeight - 1);
}

/**
 * Raw Integrated Terminal output panel (separate from structured Log Inspector).
 * - Shows the active tab's shell scrollback verbatim (ANSI SGR preserved).
 * - `↑`/`↓` scrolls when focused; `PgUp`/`PgDn` jumps half-page.
 * - Header shows tab title, shell, pid, and live/idle status.
 * - Borderless left-line `┃` style matches LogPanel for visual consistency.
 */
export const TerminalPanel = memo(function TerminalPanel({
  tab,
  width,
  height,
  isFocused,
  scrollOffset,
}: TerminalPanelProps) {
  const innerWidth = getTerminalInnerWidth(width);
  const visibleCapacity = getTerminalVisibleCapacity(height);

  const lines = tab?.outputLines ?? [];
  const total = lines.length;
  const maxOffset = Math.max(0, total - visibleCapacity);
  const clampedOffset = Math.min(Math.max(0, scrollOffset), maxOffset);
  const endIdx = total - clampedOffset;
  const startIdx = Math.max(0, endIdx - visibleCapacity);
  const visibleLines = lines.slice(startIdx, endIdx);

  const isRunning = tab?.status === 'running';
  const statusLabel = !tab
    ? 'no-tab'
    : tab.status === 'running'
      ? `● LIVE${tab.pid ? ` pid ${tab.pid}` : ''}`
      : tab.status === 'exited'
        ? `○ exited${tab.exitCode !== undefined ? ` (${tab.exitCode})` : ''}`
        : tab.status === 'error'
          ? `✕ error${tab.exitCode !== undefined ? ` (${tab.exitCode})` : ''}`
          : '○ idle';

  const titleLabel = tab ? `TERM ${tab.id} · ${tab.title}` : 'TERM';
  const leftW = visibleWidth(titleLabel) + 1 + visibleWidth(statusLabel);
  const hintBudget = Math.max(0, innerWidth - leftW - 2);
  const hints = fitHintChips(
    isFocused ? ['↑↓ scroll', 'PgUp/Dn cepat', 'Esc cmd'] : ['Ctrl+Shift+T log', 'Ctrl+Shift++ tab'],
    hintBudget,
  );
  const hintsW = visibleWidth(hints);
  const spacerW = Math.max(1, innerWidth - leftW - hintsW);

  const accentColor = isFocused ? oxeTheme.accent : isRunning ? oxeTheme.success : oxeTheme.logLineIdle;
  const emptyRowCount = Math.max(0, visibleCapacity - (visibleLines.length === 0 ? 1 : visibleLines.length));

  return (
    <Box flexDirection="column" flexShrink={0} width={width} height={height} overflow="hidden">
      {/* Header */}
      <Box height={1} flexShrink={0} width={width} overflow="hidden">
        <Text color={accentColor}>┃ </Text>
        <Text color={isFocused ? oxeTheme.accent : oxeTheme.muted} bold>
          {titleLabel}
        </Text>
        <Text> </Text>
        <Text color={isRunning ? oxeTheme.success : tab?.status === 'error' ? oxeTheme.danger : oxeTheme.dim} bold={isRunning}>
          {statusLabel}
        </Text>
        {hints ? (
          <>
            <Text>{' '.repeat(spacerW)}</Text>
            <Text color={isFocused ? oxeTheme.accent : oxeTheme.dim}>{hints}</Text>
          </>
        ) : null}
      </Box>

      {/* Body */}
      {visibleLines.length === 0 ? (
        <Box height={1} flexShrink={0} width={width} overflow="hidden">
          <Text color={accentColor}>┃ </Text>
          <Text color={oxeTheme.dim}>
            {truncateText(
              tab ? `Terminal ${tab.id} siap — ketik command lalu Enter (Ctrl+Shift+T kembali ke Log)` : 'Tidak ada terminal aktif',
              innerWidth,
            )}
          </Text>
        </Box>
      ) : (
        visibleLines.map((line, idx) => {
          const safe = visibleWidth(line) > innerWidth ? truncateAnsi(line, innerWidth) : line;
          return (
            <Box key={`${startIdx + idx}`} height={1} flexShrink={0} width={width} overflow="hidden">
              <Text color={accentColor}>┃ </Text>
              <Text wrap="truncate-end">{safe}</Text>
            </Box>
          );
        })
      )}

      {Array.from({ length: emptyRowCount }, (_, idx) => (
        <Box key={`pad-${idx}`} height={1} flexShrink={0} width={width}>
          <Text color={oxeTheme.logLineSubtle}>┃</Text>
        </Box>
      ))}
    </Box>
  );
});
