import { Box, Text } from 'ink';
import { memo, useEffect, useState } from 'react';
import { oxeTheme } from '../theme.js';
import type { ActiveProcessState } from '../types.js';
import { visibleWidth } from '../utils/ansi.js';
import { formatDuration, truncateText } from '../utils/format.js';

export interface BounceCell {
  char: string;
  intensity: 0 | 1 | 2 | 3;
}

/**
 * Pure OpenCode-style horizontal ping-pong scanner block calculator.
 * Moves a bright comet head smoothly left → right → left across `trackWidth` cells.
 */
export function computeBounceTrack(tick: number, trackWidth = 10): BounceCell[] {
  const safeWidth = Math.max(4, trackWidth);
  const span = Math.max(1, safeWidth - 1);
  const cycle = span * 2;
  const posInCycle = ((tick % cycle) + cycle) % cycle;
  const head = posInCycle <= span ? posInCycle : cycle - posInCycle;
  const movingRight = posInCycle < span;

  const cells: BounceCell[] = [];
  for (let i = 0; i < safeWidth; i += 1) {
    const dist = movingRight ? head - i : i - head;
    if (dist === 0) {
      cells.push({ char: '■', intensity: 3 });
    } else if (dist === 1) {
      cells.push({ char: '▓', intensity: 2 });
    } else if (dist === 2) {
      cells.push({ char: '▒', intensity: 1 });
    } else if (dist === -1 && (head === 0 || head === span)) {
      cells.push({ char: '▒', intensity: 1 });
    } else {
      cells.push({ char: '·', intensity: 0 });
    }
  }

  return cells;
}

export interface OpenCodeLoaderProps {
  activeProcess?: ActiveProcessState;
  width?: number;
  compact?: boolean;
  align?: 'left' | 'right';
}

/**
 * Sleek borderless 1-row OpenCode-inspired `Loading` scanner with a bright block bouncing
 * left↔right during active tasks (`npm install`, `cargo build`, etc.).
 *
 * - **When idle:** renders completely blank (`height={1}`, zero text, zero box/border)
 *   keeping footer geometry stable.
 * - **When running:** owns its own single local timer (no parent re-renders!) so ONLY
 *   the single bottom footer row updates per animation tick (zero flicker with `createLineDiffStdout`).
 */
export const OpenCodeLoader = memo(function OpenCodeLoader({
  activeProcess,
  width,
  compact = false,
  align = 'left',
}: OpenCodeLoaderProps) {
  const isRunning = activeProcess?.status === 'running';
  const isConfirming = activeProcess?.status === 'confirming';
  const startedAt = activeProcess?.startedAt ?? 0;

  const [anim, setAnim] = useState(() => ({ tick: 0, elapsedMs: 0 }));

  useEffect(() => {
    if (!isRunning && !isConfirming) {
      setAnim({ tick: 0, elapsedMs: 0 });
      return undefined;
    }
    const started = startedAt || Date.now();
    const timer = setInterval(() => {
      setAnim((prev) => ({
        tick: prev.tick + 1,
        elapsedMs: Math.max(0, Date.now() - started),
      }));
    }, isRunning ? 95 : 240);
    timer.unref?.();
    return () => clearInterval(timer);
  }, [isRunning, isConfirming, startedAt]);

  // Blank slot when idle — no box border, no brackets, no "idle" text
  if (!isRunning && !isConfirming) {
    return <Box flexShrink={0} width={width} height={1} />;
  }

  const trackWidth = compact ? 6 : 8;
  const cells = isRunning
    ? computeBounceTrack(anim.tick, trackWidth)
    : Array.from({ length: trackWidth }, (_, idx): BounceCell => ({
        char: (idx + anim.tick) % 2 === 0 ? '▪' : '·',
        intensity: (idx + anim.tick) % 2 === 0 ? 2 : 0,
      }));

  const fixedOverhead = 2 + trackWidth + 1; // paddingX(1)*2 + track + trailing space
  const labelMax = width
    ? Math.max(3, width - fixedOverhead)
    : compact
      ? 10
      : 18;

  const rawLabel = isRunning
    ? compact
      ? activeProcess.oxeCommand
      : `${activeProcess.oxeCommand} ${formatDuration(anim.elapsedMs)}`
    : 'confirm';
  const statusText = truncateText(rawLabel, labelMax);
  const showLabel = width === undefined || width >= fixedOverhead + visibleWidth(statusText);

  const cellColor = (intensity: BounceCell['intensity']): string => {
    if (isConfirming) {
      return intensity > 0 ? oxeTheme.warning : oxeTheme.dim;
    }
    switch (intensity) {
      case 3:
        return oxeTheme.brandSoft;
      case 2:
        return oxeTheme.brand;
      case 1:
        return oxeTheme.brandDark;
      default:
        return oxeTheme.dim;
    }
  };

  return (
    <Box
      flexShrink={0}
      width={width}
      height={1}
      paddingX={1}
      justifyContent={align === 'right' ? 'flex-end' : 'flex-start'}
      overflow="hidden"
    >
      <Text wrap="truncate-end">
        {cells.map((cell, idx) => (
          <Text key={idx} color={cellColor(cell.intensity)} bold={cell.intensity === 3}>
            {cell.char}
          </Text>
        ))}
        {showLabel ? (
          <>
            <Text> </Text>
            <Text color={isRunning ? oxeTheme.brandSoft : oxeTheme.warning} bold>
              {statusText}
            </Text>
          </>
        ) : null}
      </Text>
    </Box>
  );
});
