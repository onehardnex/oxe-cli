import { Box, Text } from 'ink';
import { memo } from 'react';
import { OXE_VERSION } from '../../core/version.js';
import { oxeTheme } from '../theme.js';
import { shortenPath } from '../utils/format.js';

export interface VersionDirBarProps {
  cwd: string;
  width: number;
}

/**
 * Slim `version & directory` bar placed directly above the borderless FIGlet `HEADER`
 * across portrait, medium, and landscape wireframes.
 */
export const VersionDirBar = memo(function VersionDirBar({ cwd, width }: VersionDirBarProps) {
  const versionTag = `v${OXE_VERSION}`;
  const innerWidth = Math.max(10, width - 4);
  const prefixText = `◆ ${versionTag} │ `;
  const dirMax = Math.max(4, innerWidth - prefixText.length);

  return (
    <Box
      flexShrink={0}
      width={width}
      height={3}
      borderStyle="round"
      borderColor={oxeTheme.border}
      paddingX={1}
      alignItems="center"
      overflow="hidden"
    >
      <Text wrap="truncate-end">
        <Text color={oxeTheme.brand} bold>
          ◆ {versionTag}
        </Text>
        <Text color={oxeTheme.dim}> │ </Text>
        <Text color={oxeTheme.text}>{shortenPath(cwd, dirMax)}</Text>
      </Text>
    </Box>
  );
});
