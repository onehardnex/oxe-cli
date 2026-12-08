import { Box, Text } from 'ink';
import { memo } from 'react';
import type {
  DetectedRuntimeCandidate,
  FrameworkDetectionResult,
} from '../../detection/index.js';
import { oxeTheme } from '../theme.js';
import { visibleWidth } from '../utils/ansi.js';
import { truncateText } from '../utils/format.js';

export interface FrameworkDetectorBarProps {
  width?: number;
  flexGrow?: number;
  align?: 'left' | 'right';
  activeRuntimeId?: string;
  adapterRegistered: boolean;
  framework: FrameworkDetectionResult;
  detectedCandidates: readonly DetectedRuntimeCandidate[];
  statusMessage?: string;
}

/**
 * Sleek **borderless** 1-row `OXE Detector` footer indicator matching all 3 responsive layouts.
 * Displays the connected framework/runtime (or `"Belum terkoneksi"`) and transient status notices
 * without any surrounding box border.
 */
export const FrameworkDetectorBar = memo(function FrameworkDetectorBar({
  width,
  flexGrow,
  align = 'left',
  activeRuntimeId,
  adapterRegistered,
  framework,
  detectedCandidates,
  statusMessage,
}: FrameworkDetectorBarProps) {
  const isConnected = Boolean(activeRuntimeId && adapterRegistered);

  let dot = '○';
  let tone: string = oxeTheme.warning;
  let detail = 'Belum terkoneksi';

  if (statusMessage) {
    dot = '◆';
    tone = oxeTheme.warning;
    detail = statusMessage;
  } else if (isConnected && framework.detected && framework.name) {
    dot = '●';
    tone = oxeTheme.success;
    const fwVer = framework.version ? ` ${framework.version}` : '';
    detail = `${framework.name}${fwVer} (${activeRuntimeId})`;
  } else if (isConnected) {
    dot = '◐';
    tone = oxeTheme.info;
    detail = `Belum terkoneksi · ${activeRuntimeId}`;
  } else if (framework.detected && framework.name) {
    dot = '◐';
    tone = oxeTheme.warning;
    detail = `${framework.name} · belum di-init`;
  } else if (detectedCandidates.length > 0) {
    dot = '◐';
    tone = oxeTheme.warning;
    detail = `${detectedCandidates[0]!.adapterName} · belum di-init`;
  }

  const label = width !== undefined && width < 32 ? 'OXE' : 'OXE Detector';
  const sep = ' · ';
  const padX = 1;
  const fixedW = padX * 2 + visibleWidth(label) + visibleWidth(sep) + visibleWidth(`${dot} `);
  const maxDetail = width !== undefined ? Math.max(6, width - fixedW) : 48;
  const shownDetail = truncateText(detail, maxDetail);

  return (
    <Box
      flexShrink={width !== undefined ? 0 : 1}
      flexGrow={flexGrow}
      width={width}
      height={1}
      paddingX={padX}
      justifyContent={align === 'right' ? 'flex-end' : 'flex-start'}
      overflow="hidden"
    >
      <Text wrap="truncate-end">
        <Text color={oxeTheme.brand} bold>
          {label}
        </Text>
        <Text color={oxeTheme.dim}>{sep}</Text>
        <Text color={tone} bold={isConnected && framework.detected}>
          {dot} {shownDetail}
        </Text>
      </Text>
    </Box>
  );
});
