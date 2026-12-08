import { Box, Text } from 'ink';
import { memo } from 'react';
import type {
  DetectedRuntimeCandidate,
  FrameworkDetectionResult,
  LiveRuntimeVersionInfo,
} from '../../detection/index.js';
import { oxeTheme } from '../theme.js';
import type { ActiveProcessState } from '../types.js';
import { formatDuration, truncateText } from '../utils/format.js';

export interface InfoPanelProps {
  width: number;
  height: number;
  activeRuntimeId?: string;
  adapterName?: string;
  adapterRegistered: boolean;
  packageManager?: string;
  executable?: string;
  configPath?: string;
  framework: FrameworkDetectionResult;
  runtimeVersion?: LiveRuntimeVersionInfo;
  versionLoading?: boolean;
  activeProcess?: ActiveProcessState;
  lastExitCode?: number;
  lastDurationMs?: number;
  availableCommands: readonly Array<{ command: string; source: 'project' | 'builtin' }>[number][];
  detectedCandidates: readonly DetectedRuntimeCandidate[];
}

function InfoRow({
  label,
  value,
  valueColor = oxeTheme.text,
  bold = false,
  compact = false,
  innerWidth,
}: {
  label: string;
  value: string;
  valueColor?: string;
  bold?: boolean;
  compact?: boolean;
  innerWidth: number;
}) {
  if (compact) {
    const prefix = `${label}: `;
    const valWidth = Math.max(4, innerWidth - prefix.length);
    return (
      <Box flexShrink={0} height={1}>
        <Text wrap="truncate-end">
          <Text color={oxeTheme.dim}>{prefix}</Text>
          <Text color={valueColor} bold={bold}>
            {truncateText(value, valWidth)}
          </Text>
        </Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" flexShrink={0} height={2}>
      <Text color={oxeTheme.dim} wrap="truncate-end">
        {label}
      </Text>
      <Text color={valueColor} bold={bold} wrap="truncate-end">
        {truncateText(value, innerWidth)}
      </Text>
    </Box>
  );
}

/**
 * Memoized `Information` panel rendering static/transition-only project metadata so it
 * NEVER flickers or repaints while `OpenCodeLoader` animates during execution.
 */
export const InfoPanel = memo(function InfoPanel({
  width,
  height,
  activeRuntimeId,
  adapterName,
  adapterRegistered,
  packageManager,
  executable,
  configPath,
  framework,
  runtimeVersion,
  versionLoading = false,
  activeProcess,
  lastExitCode,
  lastDurationMs,
  availableCommands,
  detectedCandidates,
}: InfoPanelProps) {
  const innerWidth = Math.max(14, width - 4);
  const innerHeight = Math.max(4, height - 2);
  const isConnected = Boolean(activeRuntimeId && adapterRegistered);
  const tightWidth = innerWidth < 22;

  const frameworkValue = !isConnected
    ? 'Belum terkoneksi'
    : framework.detected && framework.name
      ? `${framework.name}${framework.version ? ` ${framework.version}` : ''}`
      : 'Belum terkoneksi';
  const frameworkColor =
    isConnected && framework.detected ? oxeTheme.success : oxeTheme.warning;

  const baseRuntimeLabel =
    runtimeVersion?.runtimeName ?? adapterName ?? activeRuntimeId;
  const runtimeValue = !activeRuntimeId
    ? 'Belum terkoneksi'
    : !adapterRegistered
      ? `${activeRuntimeId} (missing)`
      : runtimeVersion?.runtimeVersion
        ? `${baseRuntimeLabel} ${runtimeVersion.runtimeVersion}`
        : versionLoading
          ? `${baseRuntimeLabel} (…)`
          : `${baseRuntimeLabel}`;
  const runtimeColor = !activeRuntimeId
    ? oxeTheme.warning
    : !adapterRegistered
      ? oxeTheme.danger
      : oxeTheme.brandSoft;

  const pmName = runtimeVersion?.packageManagerName ?? packageManager ?? executable;
  const pmValue = !isConnected
    ? '—'
    : pmName
      ? `${pmName}${runtimeVersion?.packageManagerVersion ? ` ${runtimeVersion.packageManagerVersion}` : ''}`
      : '—';

  const statusValue = !activeRuntimeId
    ? '○ Belum terkoneksi'
    : adapterRegistered
      ? '● Terkoneksi'
      : '✕ Adapter hilang';
  const statusColor = !activeRuntimeId
    ? oxeTheme.warning
    : adapterRegistered
      ? oxeTheme.success
      : oxeTheme.danger;

  // Keep process label steady (live elapsed timer stays strictly inside OpenCodeLoader!)
  const processValue = activeProcess
    ? activeProcess.status === 'confirming'
      ? `confirm: ${activeProcess.oxeCommand}`
      : `running: ${activeProcess.oxeCommand}`
    : 'idle';

  const exitValue =
    lastExitCode === undefined
      ? '—'
      : `${lastExitCode}${lastDurationMs !== undefined ? ` (${formatDuration(lastDurationMs)})` : ''}`;
  const exitColor =
    lastExitCode === undefined
      ? oxeTheme.dim
      : lastExitCode === 0
        ? oxeTheme.success
        : oxeTheme.danger;

  const compact = innerHeight < 15;

  const allRows = [
    {
      key: 'framework',
      label: tightWidth ? 'FW' : 'Framework',
      value: frameworkValue,
      color: frameworkColor,
      bold: isConnected && framework.detected,
    },
    {
      key: 'runtime',
      label: tightWidth ? 'RT' : 'Runtime',
      value: runtimeValue,
      color: runtimeColor,
      bold: Boolean(activeRuntimeId),
    },
    {
      key: 'pm',
      label: tightWidth ? 'PM' : compact ? 'Pkg' : 'Package Manager',
      value: pmValue,
      color: isConnected && pmName ? oxeTheme.text : oxeTheme.dim,
      bold: false,
    },
    {
      key: 'status',
      label: tightWidth ? 'St' : 'Status',
      value: tightWidth && !activeRuntimeId ? '○ Offline' : statusValue,
      color: statusColor,
      bold: false,
    },
    {
      key: 'process',
      label: tightWidth ? 'Proc' : compact ? 'Proc' : 'Process',
      value: processValue,
      color: activeProcess ? oxeTheme.brand : oxeTheme.dim,
      bold: Boolean(activeProcess),
    },
    {
      key: 'exit',
      label: tightWidth ? 'Exit' : compact ? 'Exit' : 'Last Exit Code',
      value: exitValue,
      color: exitColor,
      bold: lastExitCode !== undefined,
    },
    {
      key: 'config',
      label: tightWidth ? 'Cfg' : 'Config',
      value: configPath ? 'oxe.config.json' : 'belum di-init',
      color: configPath ? oxeTheme.success : oxeTheme.dim,
      bold: false,
    },
  ];

  const rowsPerItem = compact ? 1 : 2;
  const maxItems = Math.max(1, Math.floor((innerHeight - 1) / rowsPerItem));
  const visibleRows = allRows.slice(0, maxItems);
  const usedRows = 1 + visibleRows.length * rowsPerItem;
  const freeRows = innerHeight - usedRows;

  const cmdBodySlots = freeRows - 2; // reserves 1 blank marginTop + 1 "COMMANDS" heading
  const maxCommands =
    isConnected && availableCommands.length > 0 && cmdBodySlots >= 1
      ? availableCommands.length <= cmdBodySlots
        ? availableCommands.length
        : cmdBodySlots >= 2
          ? cmdBodySlots - 1
          : 0
      : 0;

  return (
    <Box
      flexDirection="column"
      flexShrink={0}
      width={width}
      height={height}
      borderStyle="round"
      borderColor={oxeTheme.border}
      paddingX={1}
      overflow="hidden"
    >
      <Box flexShrink={0} height={1} justifyContent="space-between" overflow="hidden">
        <Text color={oxeTheme.muted} bold wrap="truncate-end">
          {tightWidth ? 'INFO' : 'INFORMATION'}
        </Text>
        {!tightWidth && activeProcess?.pid && innerWidth >= 22 ? (
          <Text color={oxeTheme.dim} wrap="truncate-end">
            {truncateText(`pid ${activeProcess.pid}`, Math.max(4, innerWidth - 12))}
          </Text>
        ) : null}
      </Box>

      {visibleRows.map((row) => (
        <InfoRow
          key={row.key}
          label={row.label}
          value={row.value}
          valueColor={row.color}
          bold={row.bold}
          compact={compact}
          innerWidth={innerWidth}
        />
      ))}

      {maxCommands > 0 ? (
        <Box flexDirection="column" flexShrink={0} marginTop={1} overflow="hidden">
          <Text color={oxeTheme.dim} bold>
            COMMANDS
          </Text>
          {availableCommands.slice(0, maxCommands).map((item) => {
            const suffix = item.source === 'project' ? ' (custom)' : '';
            const showSuffix =
              suffix.length > 0 && item.command.length + 2 + suffix.length <= innerWidth;
            const cmdLabel = truncateText(
              `• ${item.command}`,
              showSuffix ? innerWidth - suffix.length : innerWidth,
            );
            return (
              <Text key={item.command} wrap="truncate-end">
                <Text color={item.source === 'project' ? oxeTheme.accent : oxeTheme.brandSoft}>
                  {cmdLabel}
                </Text>
                {showSuffix ? <Text color={oxeTheme.dim}>{suffix}</Text> : null}
              </Text>
            );
          })}
          {availableCommands.length > maxCommands ? (
            <Text color={oxeTheme.dim} wrap="truncate-end">
              {truncateText(
                `+${availableCommands.length - maxCommands} lainnya (Tab)`,
                innerWidth,
              )}
            </Text>
          ) : null}
        </Box>
      ) : !isConnected && detectedCandidates.length > 0 && freeRows >= 3 ? (
        <Box flexDirection="column" flexShrink={0} marginTop={1} overflow="hidden">
          <Text color={oxeTheme.warning} bold>
            TERDETEKSI
          </Text>
          {detectedCandidates.slice(0, Math.min(2, freeRows - 2)).map((c) => (
            <Text key={c.adapterId} color={oxeTheme.muted} wrap="truncate-end">
              {truncateText(
                `• ${c.adapterName} (${Math.round(c.result.confidence * 100)}%)`,
                innerWidth,
              )}
            </Text>
          ))}
        </Box>
      ) : null}
    </Box>
  );
});
