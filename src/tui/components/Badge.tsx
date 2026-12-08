import { Text } from 'ink';
import { oxeTheme } from '../theme.js';

export type BadgeTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'muted';

const TONE_COLOR: Record<BadgeTone, string> = {
  brand: oxeTheme.brand,
  success: oxeTheme.success,
  warning: oxeTheme.warning,
  danger: oxeTheme.danger,
  info: oxeTheme.info,
  accent: oxeTheme.accent,
  muted: oxeTheme.muted,
};

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  dot?: string;
  bold?: boolean;
}

export function Badge({ label, tone = 'muted', dot, bold = false }: BadgeProps) {
  const color = TONE_COLOR[tone];
  return (
    <Text color={color} bold={bold}>
      {dot ? `${dot} ${label}` : label}
    </Text>
  );
}
