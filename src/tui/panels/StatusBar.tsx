import { Box, Text } from 'ink';
import { DEFAULT_TUI_SHORTCUTS, oxeTheme } from '../theme.js';
import type { ActiveProcessState, TuiShortcutDescriptor } from '../types.js';
import { shortenPath } from '../utils/format.js';

export interface StatusBarProps {
  cwd: string;
  activeRuntimeId?: string;
  activeProcess?: ActiveProcessState;
  statusMessage?: string;
  shortcuts?: readonly TuiShortcutDescriptor[];
  terminalWidth: number;
}

/**
 * Bottom Status Bar matching PRD Section 7.2 & Section 7.3:
 * current working directory, active runtime, process status, and keyboard shortcuts.
 */
export function StatusBar({
  cwd,
  activeRuntimeId,
  activeProcess,
  statusMessage,
  shortcuts = DEFAULT_TUI_SHORTCUTS,
  terminalWidth,
}: StatusBarProps) {
  const stateLabel = !activeProcess
    ? 'IDLE'
    : activeProcess.status === 'confirming'
      ? 'CONFIRM'
      : 'RUNNING';
  const stateColor = !activeProcess
    ? oxeTheme.success
    : activeProcess.status === 'confirming'
      ? oxeTheme.warning
      : oxeTheme.brand;

  const compact = terminalWidth < 96;
  const visibleShortcuts = compact ? shortcuts.slice(0, 4) : shortcuts;

  return (
    <Box flexShrink={0} paddingX={1} justifyContent="space-between">
      <Box gap={1}>
        <Text color={stateColor} bold>
          ● {stateLabel}
        </Text>
        <Text color={oxeTheme.dim}>│</Text>
        <Text color={oxeTheme.brandSoft}>{activeRuntimeId ?? 'no-runtime'}</Text>
        {!compact ? (
          <>
            <Text color={oxeTheme.dim}>│</Text>
            <Text color={oxeTheme.muted}>{shortenPath(cwd, 26)}</Text>
          </>
        ) : null}
      </Box>

      {statusMessage ? (
        <Text color={oxeTheme.warning}>{statusMessage}</Text>
      ) : (
        <Box gap={1}>
          {visibleShortcuts.map((shortcut) => (
            <Text key={shortcut.action}>
              <Text color={oxeTheme.text} bold>
                {shortcut.key}
              </Text>
              <Text color={oxeTheme.dim}> {shortcut.label}</Text>
            </Text>
          ))}
        </Box>
      )}
    </Box>
  );
}
