import { Box, Text } from 'ink';
import { memo } from 'react';
import { oxeTheme } from '../theme.js';
import type { TerminalTab } from '../terminal/types.js';
import { MAX_TERMINAL_TABS } from '../terminal/types.js';
import { truncateText } from '../utils/format.js';

export interface TerminalTabBarProps {
  tabs: readonly TerminalTab[];
  activeTabId: number;
  viewMode: 'log' | 'terminal';
  width: number;
  runningCount: number;
}

function statusGlyph(status: TerminalTab['status']): { glyph: string; color: string } {
  switch (status) {
    case 'running':
      return { glyph: '●', color: oxeTheme.success };
    case 'exited':
      return { glyph: '○', color: oxeTheme.dim };
    case 'error':
      return { glyph: '✕', color: oxeTheme.danger };
    case 'idle':
    default:
      return { glyph: '○', color: oxeTheme.muted };
  }
}

/**
 * 1-row Integrated Terminal tab bar (max 9 tabs).
 * - Active tab is highlighted with cyan background feel + `▸` marker.
 * - Running tabs show `●` (emerald), exited `○`, error `✕` (rose).
 * - Right edge shows view mode (`LOG` / `TERM`) + running count + key hints.
 * - Fits strictly inside `width` columns (truncates titles, never overflows).
 */
export const TerminalTabBar = memo(function TerminalTabBar({
  tabs,
  activeTabId,
  viewMode,
  width,
  runningCount,
}: TerminalTabBarProps) {
  const safeWidth = Math.max(20, Math.floor(width));

  // Build tab chips: `[1 ● Terminal 1]` — active gets brackets + bold
  const chips = tabs.map((tab) => {
    const { glyph, color } = statusGlyph(tab.status);
    const isActive = tab.id === activeTabId;
    const rawTitle = tab.title || `Terminal ${tab.id}`;
    // Keep each chip compact so 9 tabs fit in 50 cols (title truncated to 10 chars)
    const shortTitle = truncateText(rawTitle, 10);
    const label = `${tab.id} ${glyph} ${shortTitle}`;
    return { tab, label, glyph, color, isActive };
  });

  // Compute available width for chips (reserve right status area)
  const rightStatus = viewMode === 'terminal' ? 'TERM' : 'LOG';
  const rightExtra = runningCount > 0 ? ` · ${runningCount} run` : '';
  const rightText = `${rightStatus}${rightExtra}`;
  const rightW = rightText.length + 2; // padding
  const chipsBudget = Math.max(10, safeWidth - rightW - 2);

  // Fit chips into budget (drop trailing tabs' titles first, keep all tab numbers)
  let usedW = 0;
  const fitted: typeof chips = [];
  for (const chip of chips) {
    const chipW = chip.label.length + 2; // brackets/spaces
    if (usedW + chipW > chipsBudget && fitted.length > 0) {
      // Show overflow marker instead of the rest
      break;
    }
    fitted.push(chip);
    usedW += chipW + 1; // +1 separator space
  }
  const overflow = chips.length - fitted.length;
  const overflowText = overflow > 0 ? `+${overflow}` : '';
  const fittedW = usedW + (overflowText ? overflowText.length + 1 : 0);
  const spacerW = Math.max(1, safeWidth - fittedW - rightW);

  return (
    <Box height={1} width={safeWidth} overflow="hidden" flexShrink={0}>
      <Text color={oxeTheme.dim}>▌ </Text>
      {fitted.map((chip, idx) => (
        <Text key={chip.tab.id}>
          {idx > 0 ? <Text> </Text> : null}
          {chip.isActive ? (
            <>
              <Text color={oxeTheme.brand} bold>
                [{chip.label}]
              </Text>
            </>
          ) : (
            <Text color={oxeTheme.muted}>
              {' '}
              {chip.label}
            </Text>
          )}
        </Text>
      ))}
      {overflowText ? (
        <Text color={oxeTheme.dim}> {overflowText}</Text>
      ) : null}
      <Text>{' '.repeat(spacerW)}</Text>
      <Text color={viewMode === 'terminal' ? oxeTheme.accent : oxeTheme.brandSoft} bold>
        {rightStatus}
      </Text>
      {runningCount > 0 ? (
        <Text color={oxeTheme.success}> {rightExtra}</Text>
      ) : null}
      <Text color={oxeTheme.dim}> </Text>
      <Text color={oxeTheme.dim}>
        {tabs.length >= MAX_TERMINAL_TABS ? '9/9' : `${tabs.length}/9`}
      </Text>
    </Box>
  );
});
