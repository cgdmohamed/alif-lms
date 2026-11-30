import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Typography';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, radius, space } from '../../theme';
import { statusInfo, type StatusTone } from '../../theme/status';

const TONE_COLORS: Record<StatusTone, { background: string; text: string }> = {
  neutral: { background: colors.background, text: colors.muted },
  primary: { background: colors.primaryLight, text: colors.primary },
  success: { background: colors.successLight, text: colors.success },
  warning: { background: colors.warningLight, text: colors.warning },
  danger: { background: colors.dangerLight, text: colors.danger },
  info: { background: colors.infoLight, text: colors.info },
};

/** Text and View styles are kept apart; the old mixed `styles.badge` is gone. */
export function Badge({
  label,
  tone = 'primary',
  status,
  icon,
  iconName,
  accessibilityLabel,
  style,
}: {
  label?: string;
  tone?: StatusTone;
  /** Raw status from the API; supplies label, tone, icon and a11y description. */
  status?: string | null;
  icon?: boolean;
  /** Explicit icon when a semantic status is not available. */
  iconName?: IconName;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const resolved = status ? statusInfo(status) : null;
  const finalTone = resolved?.tone ?? tone;
  const finalLabel = label ?? resolved?.label ?? '';
  const palette = TONE_COLORS[finalTone];
  const finalIcon = icon ? (resolved?.icon ?? 'info') : (iconName ?? null);

  return (
    <View
      style={[localStyles.view, { backgroundColor: palette.background }, style]}
      accessible
      accessibilityLabel={accessibilityLabel ?? resolved?.description ?? finalLabel}
    >
      {finalIcon ? <Icon name={finalIcon} size={fontSize.tiny} color={palette.text} /> : null}
      <Text style={[localStyles.text, { color: palette.text }]}>{finalLabel}</Text>
    </View>
  );
}

const localStyles = StyleSheet.create({
  view: {
    borderRadius: radius.pill,
    paddingHorizontal: space.sm + 2,
    paddingVertical: space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    overflow: 'hidden',
  },
  text: { fontSize: fontSize.tiny, fontWeight: '600' },
});
