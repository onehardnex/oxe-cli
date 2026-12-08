import { Box, Text } from 'ink';
import { memo } from 'react';
import { oxeTheme } from '../theme.js';
import type { TuiScrollMode } from '../types.js';
import { truncateAnsi, visibleWidth } from '../utils/ansi.js';
import { fitHintChips, truncateText } from '../utils/format.js';
import type { RenderedLogRow, RenderedLogRowTone } from '../utils/log-blocks.js';

export interface LogPanelProps {
  rows: readonly RenderedLogRow[];
  blockCount: number;
  selectedStartRow: number;
  selectedEndRow: number;
  width: number;
  height: number;
  isFocused: boolean;
  scrollMode: TuiScrollMode;
  /** Explicit top row index used when `scrollMode === 'line'` (`Ctrl+V`). */
  lineScrollTop: number;
  isRunning: boolean;
  manualScrollOffset: number;
  lockedCount: number;
}

function toneToColor(tone: RenderedLogRowTone): string {
  switch (tone) {
    case 'cmd':
      return oxeTheme.brandSoft;
    case 'native':
      return oxeTheme.accent;
    case 'success':
      return oxeTheme.success;
    case 'warning':
      return oxeTheme.warning;
    case 'danger':
    case 'stderr':
      return oxeTheme.danger;
    case 'info':
      return oxeTheme.info;
    case 'key':
      return oxeTheme.brand;
    case 'stdout':
      return oxeTheme.text;
    case 'brace':
      return oxeTheme.muted;
    case 'muted':
    default:
      return oxeTheme.dim;
  }
}

function LogRowLine({
  row,
  isFocused,
  innerWidth,
}: {
  row: RenderedLogRow;
  isFocused: boolean;
  innerWidth: number;
}) {
  const highlight = row.isSelected && isFocused && row.isHeader;

  if (row.summaryParts) {
    const { arrow, cmd, status, extra, locked } = row.summaryParts;
    const prefix = `${arrow}{ "cmd": `;
    const statusChunk = `, "status": "${status}"`;
    const suffix = row.isRunning ? '' : ' }';
    const lockBadge = locked ? ' [LOCK]' : '';
    const fixedW =
      visibleWidth(prefix) +
      2 + // opening & closing quotes around cmd
      visibleWidth(statusChunk) +
      visibleWidth(suffix) +
      visibleWidth(lockBadge);

    // If screen is extremely tight, drop to strict single truncated plain line
    if (fixedW + 2 > innerWidth) {
      return (
        <Text color={highlight ? oxeTheme.brandSoft : oxeTheme.muted} bold={highlight}>
          {truncateText(row.text, innerWidth)}
        </Text>
      );
    }

    const maxCmd = Math.max(2, innerWidth - fixedW);
    const shortCmd = truncateText(cmd, maxCmd);
    const usedW = fixedW + visibleWidth(shortCmd);
    const remainingForExtra = Math.max(0, innerWidth - usedW);
    const shownExtra =
      extra.length === 0
        ? ''
        : visibleWidth(extra) <= remainingForExtra
          ? extra
          : remainingForExtra >= 10
            ? truncateText(extra, remainingForExtra)
            : '';

    return (
      <Text bold={highlight} wrap="truncate-end">
        <Text color={highlight ? oxeTheme.brand : oxeTheme.dim}>{arrow}</Text>
        <Text color={highlight ? oxeTheme.brandSoft : oxeTheme.muted}>{'{ '}</Text>
        <Text color={oxeTheme.brand}>&quot;cmd&quot;</Text>
        <Text color={oxeTheme.dim}>: </Text>
        <Text color={oxeTheme.text} bold={highlight}>
          &quot;{shortCmd}&quot;
        </Text>
        <Text color={oxeTheme.dim}>, </Text>
        <Text color={oxeTheme.brand}>&quot;status&quot;</Text>
        <Text color={oxeTheme.dim}>: </Text>
        <Text color={toneToColor(row.statusTone)} bold>
          &quot;{status}&quot;
        </Text>
        {shownExtra ? <Text color={oxeTheme.muted}>{shownExtra}</Text> : null}
        {suffix ? (
          <Text color={highlight ? oxeTheme.brandSoft : oxeTheme.muted}>{suffix}</Text>
        ) : null}
        {locked ? (
          <Text color={oxeTheme.lock} bold>
            {' [LOCK]'}
          </Text>
        ) : null}
      </Text>
    );
  }

  if (row.kvParts) {
    const { indent, key, value, valueTone, trailingComma } = row.kvParts;
    const prefixW = visibleWidth(indent) + visibleWidth(key) + 2; // ": "
    const commaW = trailingComma ? 1 : 0;
    const valBudget = Math.max(1, innerWidth - prefixW - commaW);
    const safeValue = truncateText(value, valBudget);
    return (
      <Text wrap="truncate-end">
        <Text color={oxeTheme.dim}>{indent}</Text>
        <Text color={oxeTheme.brand}>{key}</Text>
        <Text color={oxeTheme.dim}>: </Text>
        <Text color={toneToColor(valueTone)}>{safeValue}</Text>
        {trailingComma ? <Text color={oxeTheme.dim}>,</Text> : null}
      </Text>
    );
  }

  // Raw application log output — preserves Laravel/Artisan/Vite/Vitest/Chalk ANSI styling verbatim!
  if (row.outputParts) {
    const { indent, tag, tagTone, content, preserveAnsi, fallbackTone } = row.outputParts;
    const prefixW = visibleWidth(indent) + visibleWidth(tag);
    const contentBudget = Math.max(1, innerWidth - prefixW);
    const safeContent =
      visibleWidth(content) > contentBudget ? truncateAnsi(content, contentBudget) : content;
    return (
      <Text wrap="truncate-end">
        <Text color={oxeTheme.dim}>{indent}</Text>
        {tag ? <Text color={toneToColor(tagTone)}>{tag}</Text> : null}
        {preserveAnsi ? (
          <Text>{safeContent}</Text>
        ) : (
          <Text color={toneToColor(fallbackTone)}>{safeContent}</Text>
        )}
      </Text>
    );
  }

  // Expanded header row `▶ ▾ { [LOCK]` with crisp amber lock tag
  if (row.isHeader && row.isExpanded && row.isLocked) {
    const withoutLock = row.text.replace(/ \[LOCK\]$/, '');
    const lockTag = ' [LOCK]';
    const baseText = truncateText(
      withoutLock,
      Math.max(1, innerWidth - visibleWidth(lockTag)),
    );
    return (
      <Text wrap="truncate-end">
        <Text color={highlight ? oxeTheme.brandSoft : toneToColor(row.tone)} bold={highlight}>
          {baseText}
        </Text>
        <Text color={oxeTheme.lock} bold>
          {lockTag}
        </Text>
      </Text>
    );
  }

  return (
    <Text
      color={highlight ? oxeTheme.brandSoft : toneToColor(row.tone)}
      bold={highlight || row.tone === 'danger'}
      wrap="truncate-end"
    >
      {truncateText(row.text, innerWidth)}
    </Text>
  );
}

/**
 * Computes the clamped top row index of `LogPanel` viewport so both `OxeApp` (for initializing
 * `Ctrl+V` 1-line scroll smoothly with zero jump) and `LogPanel` use identical math.
 */
export function computeLogViewportStart(params: {
  totalRows: number;
  visibleCapacity: number;
  isFocused: boolean;
  scrollMode: TuiScrollMode;
  lineScrollTop: number;
  selectedStartRow: number;
  selectedEndRow: number;
  manualScrollOffset: number;
}): number {
  const {
    totalRows,
    visibleCapacity,
    isFocused,
    scrollMode,
    lineScrollTop,
    selectedStartRow,
    selectedEndRow,
    manualScrollOffset,
  } = params;
  const maxStart = Math.max(0, totalRows - visibleCapacity);

  if (isFocused && scrollMode === 'line') {
    return Math.min(maxStart, Math.max(0, lineScrollTop));
  }

  let startIdx = maxStart;
  if (isFocused) {
    if (selectedStartRow < startIdx) {
      startIdx = selectedStartRow;
    } else if (selectedEndRow >= startIdx + visibleCapacity) {
      startIdx = Math.max(0, selectedEndRow - visibleCapacity + 1);
      if (selectedStartRow < startIdx) {
        startIdx = selectedStartRow;
      }
    }
  }

  if (manualScrollOffset !== 0) {
    startIdx = Math.min(maxStart, Math.max(0, startIdx - manualScrollOffset));
  }

  return Math.min(maxStart, Math.max(0, startIdx));
}

/**
 * Computes the inner text width of `LogPanel` (left side-line `┃` = 1 col + gutter space = 1 col + 1 right safety col).
 */
export function getLogInnerWidth(panelWidth: number): number {
  return Math.max(16, panelWidth - 3);
}

/**
 * Computes the visible body row capacity of `LogPanel` (no top/bottom borders; 1 row reserved for header).
 */
export function getLogVisibleCapacity(panelHeight: number): number {
  return Math.max(1, panelHeight - 1);
}

/**
 * Modern borderless `Log { }` panel with **ONLY a crisp vertical left side-line (`┃`)**
 * (no top, bottom, or right border — inspired by OpenCode's sleek timeline layout).
 *
 * - Eliminates right-border clipping completely and adds extra space for wide ANSI/Laravel logs
 * - Shortcut chips in the header use `fitHintChips()` so tokens like `Ctrl+K` / `Ctrl+V` are
 *   NEVER truncated mid-word into `Ctrl+`
 * - Highlights the active state & selected block subtly on the left accent bar
 */
export const LogPanel = memo(function LogPanel({
  rows,
  blockCount,
  selectedStartRow,
  selectedEndRow,
  width,
  height,
  isFocused,
  scrollMode,
  lineScrollTop,
  isRunning,
  manualScrollOffset,
  lockedCount,
}: LogPanelProps) {
  const innerWidth = getLogInnerWidth(width);
  const visibleCapacity = getLogVisibleCapacity(height);
  const maxStart = Math.max(0, rows.length - visibleCapacity);

  const startIdx = computeLogViewportStart({
    totalRows: rows.length,
    visibleCapacity,
    isFocused,
    scrollMode,
    lineScrollTop,
    selectedStartRow,
    selectedEndRow,
    manualScrollOffset,
  });

  const endIdx = Math.min(rows.length, startIdx + visibleCapacity);
  const visibleRows = rows.slice(startIdx, endIdx);
  const aboveCount = startIdx;
  const belowCount = Math.max(0, rows.length - endIdx);

  const isLineMode = isFocused && scrollMode === 'line';

  // Left vertical bar color hierarchy
  const accentLineColor = isLineMode
    ? oxeTheme.accent
    : isFocused
      ? oxeTheme.brand
      : isRunning
        ? oxeTheme.success
        : oxeTheme.logLineIdle;
  const baseLineColor = isLineMode
    ? oxeTheme.accent
    : isFocused
      ? oxeTheme.brandDark
      : isRunning
        ? oxeTheme.logLineIdle
        : oxeTheme.logLineIdle;
  const tailLineColor = isFocused || isLineMode ? baseLineColor : oxeTheme.logLineSubtle;

  // Build exact header left status string width so right hint chips NEVER clip mid-token (`Ctrl+`)
  const modeLabel = isLineMode
    ? `● BARIS ${rows.length > 0 ? `${startIdx + 1}/${maxStart + 1}` : '0/0'}`
    : isFocused
      ? '● FOKUS'
      : isRunning
        ? '● LIVE'
        : `${blockCount} log`;
  const lockBadge = lockedCount > 0 ? `[${lockedCount} LOCK]` : '';
  const leftStatusW =
    visibleWidth('LOG { }') +
    1 +
    visibleWidth(modeLabel) +
    (lockBadge ? 1 + visibleWidth(lockBadge) : 0);

  const aboveTag = aboveCount > 0 && isLineMode ? `↑${aboveCount}` : '';
  const belowTag = belowCount > 0 ? `↓+${belowCount}` : '';
  const scrollTagsW =
    (aboveTag ? visibleWidth(aboveTag) + 1 : 0) +
    (belowTag ? visibleWidth(belowTag) + 1 : 0);

  const hintBudget = Math.max(0, innerWidth - leftStatusW - scrollTagsW - 2);
  const candidateChips: readonly string[] = isLineMode
    ? ['↑↓ 1-baris', 'Ctrl+V log', 'g/G ujung', 'Ctrl+L lock', 'Esc cmd']
    : isFocused
      ? ['↑↓ pilih', 'Enter buka', 'Ctrl+L lock', 'Ctrl+V 1L', 'Esc cmd']
      : ['Ctrl+K log', 'Ctrl+L lock', 'Ctrl+V 1L'];
  const fittedHints = fitHintChips(candidateChips, hintBudget);

  const rightTotalW =
    (aboveTag ? visibleWidth(aboveTag) : 0) +
    (aboveTag && (belowTag || fittedHints) ? 1 : 0) +
    (belowTag ? visibleWidth(belowTag) : 0) +
    (belowTag && fittedHints ? 1 : 0) +
    visibleWidth(fittedHints);
  const headerSpacerW = Math.max(1, innerWidth - leftStatusW - rightTotalW);

  const emptyRowCount = Math.max(
    0,
    visibleCapacity - (visibleRows.length === 0 ? 1 : visibleRows.length),
  );

  return (
    <Box
      flexDirection="column"
      flexShrink={0}
      width={width}
      height={height}
      overflow="hidden"
    >
      {/* Header row with continuous left side-line ┃ (no top, bottom, or right border!) */}
      <Box height={1} flexShrink={0} width={width} overflow="hidden">
        <Text color={accentLineColor}>┃ </Text>
        <Text
          color={isLineMode ? oxeTheme.accent : isFocused ? oxeTheme.brand : oxeTheme.muted}
          bold
        >
          LOG {'{ }'}
        </Text>
        <Text> </Text>
        {isLineMode ? (
          <Text color={oxeTheme.accent} bold>
            {modeLabel}
          </Text>
        ) : isFocused ? (
          <Text color={oxeTheme.brandSoft} bold>
            {modeLabel}
          </Text>
        ) : isRunning ? (
          <Text color={oxeTheme.success} bold>
            {modeLabel}
          </Text>
        ) : (
          <Text color={oxeTheme.dim}>{modeLabel}</Text>
        )}
        {lockBadge ? (
          <Text color={oxeTheme.lock} bold>
            {' '}
            {lockBadge}
          </Text>
        ) : null}
        {rightTotalW > 0 && leftStatusW + 1 + rightTotalW <= innerWidth ? (
          <>
            <Text>{' '.repeat(headerSpacerW)}</Text>
            {aboveTag ? <Text color={oxeTheme.dim}>{aboveTag}</Text> : null}
            {aboveTag && (belowTag || fittedHints) ? <Text> </Text> : null}
            {belowTag ? <Text color={oxeTheme.warning}>{belowTag}</Text> : null}
            {belowTag && fittedHints ? <Text> </Text> : null}
            {fittedHints ? (
              <Text color={isFocused ? oxeTheme.brandSoft : oxeTheme.dim}>{fittedHints}</Text>
            ) : null}
          </>
        ) : null}
      </Box>

      {/* Body log rows — each anchored by ONLY the left vertical side-line ┃ */}
      {visibleRows.length === 0 ? (
        <Box height={1} flexShrink={0} width={width} overflow="hidden">
          <Text color={baseLineColor}>┃ </Text>
          <Text color={oxeTheme.dim}>
            {truncateText(
              '{ "status": "empty", "hint": "Ketik command di bawah lalu Enter" }',
              innerWidth,
            )}
          </Text>
        </Box>
      ) : (
        visibleRows.map((row) => {
          const rowBarColor = row.isSelected
            ? isLineMode
              ? oxeTheme.accent
              : isFocused
                ? oxeTheme.brand
                : row.isRunning
                  ? oxeTheme.success
                  : oxeTheme.muted
            : row.isLocked
              ? oxeTheme.lock
              : baseLineColor;

          return (
            <Box key={row.rowKey} height={1} flexShrink={0} width={width} overflow="hidden">
              <Text color={rowBarColor}>┃ </Text>
              <LogRowLine row={row} isFocused={isFocused} innerWidth={innerWidth} />
            </Box>
          );
        })
      )}

      {/* Continuous subtle vertical left side-line down to the bottom of the Log area */}
      {Array.from({ length: emptyRowCount }, (_, idx) => (
        <Box key={`pad-${idx}`} height={1} flexShrink={0} width={width}>
          <Text color={tailLineColor}>┃</Text>
        </Box>
      ))}
    </Box>
  );
});
