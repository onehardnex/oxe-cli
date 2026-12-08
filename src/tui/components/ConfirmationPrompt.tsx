import { Box, Text } from 'ink';
import { memo } from 'react';
import type { ExecutionSpec } from '../../core/translator/index.js';
import { oxeTheme } from '../theme.js';
import { visibleWidth } from '../utils/ansi.js';
import { fitHintChips, shortenPath, truncateText } from '../utils/format.js';

export interface ConfirmationPromptProps {
  spec: ExecutionSpec;
  maxWidth?: number;
}

/**
 * Modern borderless warm-amber elevated slab confirmation banner (`height={3}`) with
 * thick amber left bar `▌` matching the elevated `CommandInput` aesthetic — exact-width
 * cell padding ensures zero right-edge overflow even on narrow 50-col Termux screens.
 */
export const ConfirmationPrompt = memo(function ConfirmationPrompt({
  spec,
  maxWidth = 80,
}: ConfirmationPromptProps) {
  const safeWidth = Math.max(24, Math.floor(maxWidth));
  const bodyWidth = safeWidth - 1;
  const pad = safeWidth >= 56 ? '  ' : ' ';
  const bg = oxeTheme.confirmBg;
  const bar = oxeTheme.warning;

  const title = '▲ CONFIRM EXECUTION';
  const hintBudget = Math.max(0, bodyWidth - pad.length * 2 - visibleWidth(title) - 2);
  const hintText = fitHintChips(['y run', 'n/Esc cancel'], hintBudget);
  const row1Mid = Math.max(
    0,
    bodyWidth - pad.length - visibleWidth(title) - (hintText ? visibleWidth(hintText) + pad.length : 0),
  );

  const cmdPrefix = 'Command: ';
  const cmdMax = Math.max(4, bodyWidth - pad.length * 2 - visibleWidth(cmdPrefix));
  const shownCmd = truncateText(spec.displayCommand, cmdMax);
  const row2Trail = Math.max(
    0,
    bodyWidth - pad.length - visibleWidth(cmdPrefix) - visibleWidth(shownCmd),
  );

  const sourceLabel = spec.adapterId ? `${spec.source} (${spec.adapterId})` : spec.source;
  const metaPrefix = `Source : ${sourceLabel}`;
  const metaBudget = Math.max(4, bodyWidth - pad.length * 2);
  let metaLine: string;
  const dirSep = ' · Dir: ';
  const remForDir = metaBudget - visibleWidth(metaPrefix) - visibleWidth(dirSep);
  if (remForDir >= 8) {
    metaLine = `${metaPrefix}${dirSep}${shortenPath(spec.cwd, remForDir)}`;
  } else {
    metaLine = truncateText(metaPrefix, metaBudget);
  }
  const row3Trail = Math.max(0, bodyWidth - pad.length - visibleWidth(metaLine));

  return (
    <Box flexDirection="column" flexShrink={0} width={safeWidth} height={3} overflow="hidden">
      <Box height={1} width={safeWidth} overflow="hidden">
        <Text color={bar} backgroundColor={bg}>▌</Text>
        <Text backgroundColor={bg}>{pad}</Text>
        <Text color={oxeTheme.warning} backgroundColor={bg} bold>
          {title}
        </Text>
        <Text backgroundColor={bg}>{' '.repeat(row1Mid)}</Text>
        {hintText ? (
          <>
            <Text color={oxeTheme.text} backgroundColor={bg}>
              {hintText}
            </Text>
            <Text backgroundColor={bg}>{pad}</Text>
          </>
        ) : null}
      </Box>

      <Box height={1} width={safeWidth} overflow="hidden">
        <Text color={bar} backgroundColor={bg}>▌</Text>
        <Text backgroundColor={bg}>{pad}</Text>
        <Text color={oxeTheme.muted} backgroundColor={bg}>
          {cmdPrefix}
        </Text>
        <Text color={oxeTheme.brandSoft} backgroundColor={bg} bold>
          {shownCmd}
        </Text>
        <Text backgroundColor={bg}>{' '.repeat(row2Trail)}</Text>
      </Box>

      <Box height={1} width={safeWidth} overflow="hidden">
        <Text color={bar} backgroundColor={bg}>▌</Text>
        <Text backgroundColor={bg}>{pad}</Text>
        <Text color={oxeTheme.muted} backgroundColor={bg}>
          {metaLine}
        </Text>
        <Text backgroundColor={bg}>{' '.repeat(row3Trail)}</Text>
      </Box>
    </Box>
  );
});
