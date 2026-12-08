import { Box, Text } from 'ink';
import { memo, useMemo } from 'react';
import { oxeTheme } from '../theme.js';
import { getResponsiveFigletBanner } from '../utils/figlet-banner.js';

export interface HeaderProps {
  width: number;
  height: number;
}

/**
 * Borderless solid/thick block FIGlet `OXE CLI` banner (`OXE` in blue, `CLI` in white).
 * Strictly uses filled heavy block fonts (`ANSI Shadow`, `ANSI Regular`, `ANSI Compact`,
 * `Pagga`, `Micro Block`) across all terminal sizes — never thin line-art fonts, and never
 * wrapped in a box border.
 */
export const Header = memo(function Header({ width, height }: HeaderProps) {
  const innerWidth = Math.max(8, width);
  const innerHeight = Math.max(1, height);

  const banner = useMemo(
    () => getResponsiveFigletBanner(innerWidth, innerHeight, 'OXE CLI'),
    [innerWidth, innerHeight],
  );

  const midRow = Math.ceil(banner.splitRows.length / 2);

  return (
    <Box
      flexDirection="column"
      flexShrink={0}
      width={width}
      height={height}
      alignItems="center"
      justifyContent="center"
      overflow="hidden"
    >
      {banner.splitRows.map((row, idx) => (
        <Text key={idx} wrap="truncate-end">
          <Text color={idx < midRow ? oxeTheme.logoOxeTop : oxeTheme.logoOxe} bold>
            {row.oxe}
          </Text>
          {row.gap ? <Text>{row.gap}</Text> : null}
          {row.cli ? (
            <Text color={oxeTheme.logoCli} bold>
              {row.cli}
            </Text>
          ) : null}
        </Text>
      ))}
    </Box>
  );
});
