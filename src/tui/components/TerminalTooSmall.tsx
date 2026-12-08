import { Box, Text } from 'ink';
import { memo } from 'react';
import { OXE_VERSION } from '../../core/version.js';
import { oxeTheme } from '../theme.js';
import type { TerminalSizeCheck } from '../utils/layout.js';

export interface TerminalTooSmallProps {
  check: TerminalSizeCheck;
  hasActiveProcess?: boolean;
}

/**
 * Responsive fallback screen shown whenever the terminal is too small or zoomed in
 * (below `TUI_MIN_COLUMNS × TUI_MIN_ROWS`). Automatically adapts down to extreme
 * mobile zoom levels (`< 36` cols or `< 12` rows) without clipping or broken borders,
 * and lets the user zoom back out seamlessly (preserving session state) or exit via
 * Ctrl+C / Ctrl+D.
 */
export const TerminalTooSmall = memo(function TerminalTooSmall({
  check,
  hasActiveProcess = false,
}: TerminalTooSmallProps) {
  const cols = Math.max(1, check.columns);
  const rows = Math.max(1, check.rows);

  // Ultra-compact borderless layout for extreme zoom levels
  if (cols < 36 || rows < 12) {
    return (
      <Box
        flexDirection="column"
        width={cols}
        height={rows}
        justifyContent="center"
        overflow="hidden"
      >
        <Box flexShrink={0}>
          <Text wrap="truncate-end">
            <Text color={oxeTheme.logoOxe} bold>
              OXE
            </Text>{' '}
            <Text color={oxeTheme.logoCli} bold>
              CLI
            </Text>{' '}
            <Text color={oxeTheme.warning} bold>
              !
            </Text>
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text color={oxeTheme.warning} bold wrap="wrap">
            Layar terlalu zoom/besar.
          </Text>
        </Box>
        {rows >= 4 ? (
          <Box flexShrink={0}>
            <Text color={oxeTheme.text} wrap="wrap">
              Perkecil ({check.columns}×{check.rows}, min {check.minColumns}×{check.minRows}).
            </Text>
          </Box>
        ) : null}
        {rows >= 6 ? (
          <Box flexShrink={0}>
            <Text color={oxeTheme.muted} wrap="wrap">
              Atau pakai oxe-lite / CLI biasa.
            </Text>
          </Box>
        ) : null}
        {rows >= 7 ? (
          <Box flexShrink={0}>
            <Text color={oxeTheme.dim} wrap="truncate-end">
              Ctrl+C / Ctrl+D keluar
            </Text>
          </Box>
        ) : null}
      </Box>
    );
  }

  const cardWidth = Math.min(cols - 2, 56);
  const spacious = rows >= 17;
  const relaxed = rows >= 14;
  const showTips = rows >= 17 && cardWidth >= 42;
  const showActiveNote = hasActiveProcess && rows >= 16;

  return (
    <Box
      flexDirection="column"
      width={cols}
      height={rows}
      alignItems="center"
      justifyContent="center"
      overflow="hidden"
    >
      <Box
        flexDirection="column"
        width={cardWidth}
        borderStyle="round"
        borderColor={oxeTheme.warning}
        paddingX={cardWidth >= 42 ? 2 : 1}
        paddingY={spacious ? 1 : 0}
        flexShrink={0}
      >
        {/* Header: two-tone OXE CLI + warning badge */}
        <Box justifyContent="space-between" marginBottom={relaxed ? 1 : 0} flexShrink={0}>
          <Text wrap="truncate-end">
            <Text color={oxeTheme.logoOxeTop} bold>
              OXE
            </Text>{' '}
            <Text color={oxeTheme.logoCli} bold>
              CLI
            </Text>{' '}
            <Text color={oxeTheme.dim}>v{OXE_VERSION}</Text>
          </Text>
          <Text color={oxeTheme.warning} bold>
            ! ZOOM
          </Text>
        </Box>

        {/* Main warning message */}
        <Box flexDirection="column" flexShrink={0}>
          <Text color={oxeTheme.warning} bold wrap="wrap">
            Layar terlalu zoom/besar.
          </Text>
          <Text color={oxeTheme.text} wrap="wrap">
            Perkecil agar dapat menggunakan OXE TUI.
          </Text>
        </Box>

        {/* Live current vs minimum size */}
        <Box marginTop={relaxed ? 1 : 0} flexShrink={0}>
          <Text color={oxeTheme.muted} wrap="truncate-end">
            Ukuran:{' '}
            <Text color={check.widthTooSmall ? oxeTheme.danger : oxeTheme.success} bold>
              {check.columns}
            </Text>
            <Text color={oxeTheme.dim}>×</Text>
            <Text color={check.heightTooSmall ? oxeTheme.danger : oxeTheme.success} bold>
              {check.rows}
            </Text>
            <Text color={oxeTheme.dim}>
              {' '}
              (min {check.minColumns}×{check.minRows})
            </Text>
          </Text>
        </Box>

        {/* Alternative guidance: oxe-lite or normal CLI */}
        <Box flexDirection="column" marginTop={relaxed ? 1 : 0} flexShrink={0}>
          <Text color={oxeTheme.text} wrap="wrap">
            Jika tidak ingin, gunakan{' '}
            <Text color={oxeTheme.brandSoft} bold>
              oxe-lite
            </Text>{' '}
            atau CLI biasa.
          </Text>
          {showTips ? (
            <Text color={oxeTheme.dim} wrap="wrap">
              Zoom out di Termux / perbesar terminal untuk lanjut otomatis.
            </Text>
          ) : null}
          {showActiveNote ? (
            <Text color={oxeTheme.success} wrap="truncate-end">
              ● Proses aktif tetap berjalan di latar.
            </Text>
          ) : null}
        </Box>

        {/* Exit keybind hint */}
        <Box marginTop={relaxed ? 1 : 0} flexShrink={0}>
          <Text color={oxeTheme.dim} wrap="truncate-end">
            {cardWidth >= 39 ? 'Tekan ' : ''}
            <Text color={oxeTheme.text} bold>
              Ctrl+C
            </Text>{' '}
            /{' '}
            <Text color={oxeTheme.text} bold>
              Ctrl+D
            </Text>{' '}
            untuk keluar
          </Text>
        </Box>
      </Box>
    </Box>
  );
});
