import { Box, Text } from 'ink';
import { oxeTheme } from '../theme.js';
import type { OutputLine, OutputLineKind } from '../types.js';

export interface OutputPanelProps {
  lines: readonly OutputLine[];
  height: number;
  scrollOffset: number;
  isRunning: boolean;
  showTimestamps?: boolean;
}

function lineStyle(kind: OutputLineKind): {
  color: string;
  bold?: boolean;
  dimColor?: boolean;
  prefix?: string;
} {
  switch (kind) {
    case 'banner':
      return { color: oxeTheme.brand, bold: true };
    case 'command':
      return { color: oxeTheme.brandSoft, bold: true };
    case 'translation':
      return { color: oxeTheme.accent };
    case 'stdout':
      return { color: oxeTheme.text };
    case 'stderr':
      return { color: oxeTheme.danger, prefix: '│ ' };
    case 'success':
      return { color: oxeTheme.success, bold: true };
    case 'warn':
      return { color: oxeTheme.warning };
    case 'error':
      return { color: oxeTheme.danger, bold: true };
    case 'info':
      return { color: oxeTheme.info };
    case 'system':
    default:
      return { color: oxeTheme.muted };
  }
}

export function OutputPanel({
  lines,
  height,
  scrollOffset,
  isRunning,
  showTimestamps = false,
}: OutputPanelProps) {
  // Account for top/bottom borders (2) and panel title bar (1)
  const visibleCapacity = Math.max(4, height - 3);
  const maxOffset = Math.max(0, lines.length - visibleCapacity);
  const clampedOffset = Math.min(Math.max(0, scrollOffset), maxOffset);
  const endIdx = lines.length - clampedOffset;
  const startIdx = Math.max(0, endIdx - visibleCapacity);
  const visibleLines = lines.slice(startIdx, endIdx);

  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      flexShrink={1}
      width={0}
      height={height}
      borderStyle="round"
      borderColor={oxeTheme.border}
      paddingX={1}
      overflow="hidden"
    >
      <Box justifyContent="space-between" flexShrink={0} height={1}>
        <Text color={oxeTheme.muted} bold>
          OUTPUT
        </Text>
        <Box gap={2}>
          {clampedOffset > 0 ? (
            <Text color={oxeTheme.warning}>
              ↑ +{clampedOffset} below (PgDn)
            </Text>
          ) : isRunning ? (
            <Text color={oxeTheme.success}>● STREAMING</Text>
          ) : (
            <Text color={oxeTheme.dim}>LIVE</Text>
          )}
          <Text color={oxeTheme.dim}>{lines.length} lines</Text>
        </Box>
      </Box>

      <Box flexDirection="column" flexGrow={1} overflow="hidden">
        {visibleLines.map((line) => {
          const style = lineStyle(line.kind);
          return (
            <Text
              key={line.id}
              color={style.color}
              bold={style.bold}
              dimColor={style.dimColor}
              wrap="truncate-end"
            >
              {showTimestamps ? (
                <Text color={oxeTheme.dim}>[{line.timestamp}] </Text>
              ) : null}
              {style.prefix ?? ''}
              {line.text}
            </Text>
          );
        })}
      </Box>
    </Box>
  );
}
