import { StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, radius, space } from '../../theme';
import { AppButton } from './AppButton';

/** Empty states always say why there is nothing and offer a contextual next step. */
export function EmptyState({
  icon = 'empty',
  title,
  reason,
  actionLabel,
  onAction,
}: {
  icon?: IconName;
  title: string;
  reason: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={localStyles.card} accessible accessibilityLabel={`${title}. ${reason}`}>
      <View style={localStyles.iconWrap}>
        <Icon name={icon} size={28} color={colors.primary} />
      </View>
      <Text style={localStyles.title}>{title}</Text>
      <Text style={localStyles.reason}>{reason}</Text>
      {actionLabel && onAction ? <AppButton label={actionLabel} variant="quiet" onPress={onAction} /> : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: space.sm,
    padding: space.lg + 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.text, fontSize: fontSize.section, fontWeight: 'bold', textAlign: 'center' },
  reason: { color: colors.muted, fontSize: fontSize.tiny + 1, textAlign: 'center', lineHeight: 18 },
});
