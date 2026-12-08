import { Box, Text } from 'ink';
import { memo } from 'react';
import { oxeTheme } from '../theme.js';
import type { TuiScrollMode } from '../types.js';
import { codePointWidth, visibleWidth } from '../utils/ansi.js';
import type { CompletionCandidate } from '../utils/completion.js';
import { fitHintChips, sliceTailVisible, truncateText } from '../utils/format.js';

export interface CommandInputProps {
  value: string;
  cursor: number;
  ghostSuffix: string;
  suggestions: readonly CompletionCandidate[];
  showSuggestions: boolean;
  disabled: boolean;
  isFocused: boolean;
  isConfirming?: boolean;
  slashActive?: boolean;
  modalActive?: boolean;
  scrollMode?: TuiScrollMode;
  disabledHint?: string;
  historyCount: number;
  width: number;
}

/** Slices the leading visible cells of a plain string without appending ellipsis (ideal for ghost suffix). */
function sliceHeadPlain(text: string, maxWidth: number): string {
  if (maxWidth <= 0 || text.length === 0) {
    return '';
  }
  let used = 0;
  let out = '';
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const w = codePointWidth(cp);
    if (used + w > maxWidth) {
      break;
    }
    out += text.slice(i, i + step);
    used += w;
    i += step;
  }
  return out;
}

/**
 * Modern OpenCode-inspired borderless `input cmd` panel:
 * - Solid slightly elevated background block (`#1f2937` focused / `#161d29` unfocused)
 *   padded edge-to-edge to exact `width` terminal columns (zero rectangular border!)
 * - Crisp thick vertical left accent bar (`▌`) colored by live mode (cyan=CMD, violet=BARIS,
 *   emerald=RUN, amber=CONFIRM, slate=LOG)
 * - Row 1: top breathing space · Row 2: unobstructed full-width prompt line with sliding
 *   horizontal cursor window · Row 3: subtle mode badge + complete-only `fitHintChips()`
 *   (never truncated mid-token like `Ctrl+`)
 */
export const CommandInput = memo(function CommandInput({
  value,
  cursor,
  ghostSuffix,
  suggestions,
  showSuggestions,
  disabled,
  isFocused,
  isConfirming = false,
  slashActive = false,
  modalActive = false,
  scrollMode = 'block',
  disabledHint,
  historyCount,
  width,
}: CommandInputProps) {
  const safeWidth = Math.max(20, Math.floor(width));
  const bodyWidth = safeWidth - 1; // 1 col reserved for thick left accent bar `▌`
  const padLeft = safeWidth >= 56 ? '  ' : ' ';
  const padRight = safeWidth >= 56 ? '  ' : ' ';
  const padLeftW = padLeft.length;
  const padRightW = padRight.length;

  const isLineMode = !isFocused && scrollMode === 'line';
  const surfaceBg = disabled
    ? oxeTheme.inputBgDisabled
    : isFocused
      ? oxeTheme.inputBgFocused
      : oxeTheme.inputBgIdle;

  const leftBarColor = isConfirming
    ? oxeTheme.warning
    : disabled
      ? oxeTheme.success
      : isLineMode
        ? oxeTheme.accent
        : isFocused
          ? oxeTheme.brand
          : oxeTheme.inputBarIdle;

  const promptText = 'oxe ❯ ';
  const promptW = visibleWidth(promptText);
  const inputAreaW = Math.max(4, bodyWidth - padLeftW - promptW - padRightW);

  const safeCursor = Math.max(0, Math.min(cursor, value.length));
  const before = value.slice(0, safeCursor);
  const rawAtCursor = value[safeCursor] ?? ' ';
  const rawAfter = safeCursor < value.length ? value.slice(safeCursor + 1) : '';
  const showGhost =
    isFocused && !disabled && safeCursor === value.length && ghostSuffix.length > 0;
  const isEmpty = value.length === 0;

  // Placeholder copy sized smoothly to input width (avoids awkward ellipses)
  const placeholderText = !isFocused
    ? scrollMode === 'line'
      ? 'Mode Scroll 1-Baris aktif — gunakan ↑ / ↓'
      : 'Mode Log aktif — gunakan ↑ / ↓ & Enter'
    : inputAreaW >= 62
      ? 'Ketik command atau /help (build, test, install, clear)'
      : inputAreaW >= 44
        ? 'Ketik command atau /help untuk menu'
        : 'Ketik command atau /help…';

  // Build Row 2 exact-width fill metrics
  let row2TrailCount = 0;
  let shownBefore = '';
  let cursorChar = ' ';
  let shownAfter = '';
  let shownDisabled = '';
  let shownPlaceholder = '';

  if (disabled) {
    shownDisabled = truncateText(
      disabledHint ?? 'Proses berjalan — Ctrl+C untuk batal…',
      inputAreaW,
    );
    row2TrailCount = Math.max(0, bodyWidth - padLeftW - promptW - visibleWidth(shownDisabled));
  } else if (isEmpty) {
    const cursorW = isFocused ? 1 : 0;
    shownPlaceholder = truncateText(placeholderText, Math.max(1, inputAreaW - cursorW));
    row2TrailCount = Math.max(
      0,
      bodyWidth - padLeftW - promptW - cursorW - visibleWidth(shownPlaceholder),
    );
  } else {
    cursorChar = showGhost ? (Array.from(ghostSuffix)[0] ?? ' ') : rawAtCursor;
    const cursorW = isFocused ? Math.max(1, visibleWidth(cursorChar)) : visibleWidth(value[safeCursor] ?? '');
    const maxBefore = Math.max(0, inputAreaW - cursorW);
    shownBefore =
      visibleWidth(before) <= maxBefore ? before : sliceTailVisible(before, maxBefore);
    const remAfter = Math.max(0, inputAreaW - visibleWidth(shownBefore) - cursorW);
    const sourceAfter = showGhost
      ? Array.from(ghostSuffix).slice(1).join('')
      : rawAfter;
    shownAfter = showGhost
      ? sliceHeadPlain(sourceAfter, remAfter)
      : visibleWidth(sourceAfter) <= remAfter
        ? sourceAfter
        : truncateText(sourceAfter, remAfter);
    const usedInputW = visibleWidth(shownBefore) + cursorW + visibleWidth(shownAfter);
    row2TrailCount = Math.max(0, bodyWidth - padLeftW - promptW - usedInputW);
  }

  // Row 3: subtle mode badge & complete-only hint chips (zero mid-token `Ctrl+` truncation!)
  const modeTag = isConfirming
    ? 'CONFIRM'
    : disabled
      ? 'RUN'
      : modalActive
        ? 'POPUP'
        : slashActive
          ? 'SLASH'
          : isLineMode
            ? 'BARIS'
            : !isFocused
              ? 'LOG'
              : 'CMD';
  const modeColor = isConfirming
    ? oxeTheme.warning
    : disabled
      ? oxeTheme.success
      : modalActive || slashActive
        ? oxeTheme.brandSoft
        : isLineMode
          ? oxeTheme.accent
          : isFocused
            ? oxeTheme.brand
            : oxeTheme.muted;
  const histTag =
    isFocused && !disabled && !slashActive && !modalActive && historyCount > 0
      ? ` · hist:${historyCount}`
      : '';
  const row3LeftW = padLeftW + visibleWidth(modeTag) + visibleWidth(histTag);

  const row3Chips: readonly string[] = isConfirming
    ? ['y jalankan', 'n batal', 'Esc batal']
    : disabled
      ? ['Ctrl+C batal', 'Ctrl+D keluar']
      : modalActive
        ? ['↑↓ scroll', 'Enter pilih', 'Ctrl+X tutup']
        : slashActive
          ? ['↑↓ scroll', 'Enter pilih', 'Ctrl+X tutup', 'Tab isi']
          : isLineMode
            ? ['↑↓ 1-baris', 'g/G ujung', 'Ctrl+V log', 'Esc balik']
            : !isFocused
              ? ['Ctrl+L lock', 'Ctrl+V 1L', 'Ctrl+K balik', 'Esc balik']
              : ['/help menu', 'Enter run', 'Tab complete', 'Ctrl+K log', 'Ctrl+V 1L'];
  const row3HintBudget = Math.max(0, bodyWidth - row3LeftW - padRightW - 2);
  const row3Hints = fitHintChips(row3Chips, row3HintBudget);
  const row3HintsW = visibleWidth(row3Hints);
  const row3MidSpaces = Math.max(
    0,
    bodyWidth - row3LeftW - (row3HintsW > 0 ? row3HintsW + padRightW : 0),
  );

  // Sleek 1-row borderless Tab autocomplete strip (complete chips only!)
  const suggestionStrip =
    showSuggestions && suggestions.length > 1
      ? fitHintChips(
          suggestions.slice(0, 8).map((s) => s.command),
          Math.max(0, safeWidth - 7),
          '  ',
        )
      : '';

  return (
    <Box flexDirection="column" flexShrink={0} width={safeWidth} overflow="hidden">
      {suggestionStrip ? (
        <Box height={1} width={safeWidth} overflow="hidden">
          <Text color={oxeTheme.brand}>▌ </Text>
          <Text color={oxeTheme.dim}>Tab: </Text>
          <Text color={oxeTheme.brandSoft}>{suggestionStrip}</Text>
        </Box>
      ) : null}

      {/* Row 1: top breathing space inside solid elevated block */}
      <Box height={1} width={safeWidth} overflow="hidden">
        <Text color={leftBarColor} backgroundColor={surfaceBg}>
          ▌
        </Text>
        <Text backgroundColor={surfaceBg}>{' '.repeat(bodyWidth)}</Text>
      </Box>

      {/* Row 2: active prompt typing line (edge-to-edge solid background block) */}
      <Box height={1} width={safeWidth} overflow="hidden">
        <Text color={leftBarColor} backgroundColor={surfaceBg}>
          ▌
        </Text>
        <Text backgroundColor={surfaceBg}>{padLeft}</Text>
        <Text
          color={isFocused && !disabled ? oxeTheme.brand : oxeTheme.muted}
          backgroundColor={surfaceBg}
          bold
        >
          {promptText}
        </Text>

        {disabled ? (
          <Text color={oxeTheme.muted} backgroundColor={surfaceBg}>
            {shownDisabled}
          </Text>
        ) : isEmpty ? (
          <>
            {isFocused ? (
              <Text color={surfaceBg} backgroundColor={oxeTheme.brand}>
                {' '}
              </Text>
            ) : null}
            <Text color={oxeTheme.dim} backgroundColor={surfaceBg}>
              {shownPlaceholder}
            </Text>
          </>
        ) : (
          <>
            {shownBefore ? (
              <Text color={oxeTheme.text} backgroundColor={surfaceBg}>
                {shownBefore}
              </Text>
            ) : null}
            {isFocused ? (
              <Text color={surfaceBg} backgroundColor={oxeTheme.brand} bold>
                {cursorChar}
              </Text>
            ) : value[safeCursor] ? (
              <Text color={oxeTheme.muted} backgroundColor={surfaceBg}>
                {value[safeCursor]}
              </Text>
            ) : null}
            {shownAfter ? (
              <Text
                color={showGhost ? oxeTheme.dim : oxeTheme.text}
                backgroundColor={surfaceBg}
              >
                {shownAfter}
              </Text>
            ) : null}
          </>
        )}

        {row2TrailCount > 0 ? (
          <Text backgroundColor={surfaceBg}>{' '.repeat(row2TrailCount)}</Text>
        ) : null}
      </Box>

      {/* Row 3: subtle mode badge & complete shortcut chips inside solid elevated block */}
      <Box height={1} width={safeWidth} overflow="hidden">
        <Text color={leftBarColor} backgroundColor={surfaceBg}>
          ▌
        </Text>
        <Text backgroundColor={surfaceBg}>{padLeft}</Text>
        <Text color={modeColor} backgroundColor={surfaceBg} bold>
          {modeTag}
        </Text>
        {histTag ? (
          <Text color={oxeTheme.dim} backgroundColor={surfaceBg}>
            {histTag}
          </Text>
        ) : null}
        <Text backgroundColor={surfaceBg}>{' '.repeat(row3MidSpaces)}</Text>
        {row3Hints ? (
          <>
            <Text color={oxeTheme.dim} backgroundColor={surfaceBg}>
              {row3Hints}
            </Text>
            <Text backgroundColor={surfaceBg}>{padRight}</Text>
          </>
        ) : null}
      </Box>
    </Box>
  );
});
