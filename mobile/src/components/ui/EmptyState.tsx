import { StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { Ring, Sphere } from '../art/GeometricShapes';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, lineHeight, radius, space } from '../../theme';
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
    <View style={localStyles.card}>
      <View style={localStyles.art} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants">
        <Ring size={80} opacity={0.35} style={{ position: 'absolute', left: 0, top: 0 }} />
        <Sphere size={30} style={{ position: 'absolute', right: 0, bottom: 0 }} />
        <View style={localStyles.iconWrap}>
        <Icon name={icon} size={28} color={colors.primary} />
        </View>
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
  },
  art: { width: 108, height: 88, justifyContent: 'center', alignItems: 'center' },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    alignSelf: 'stretch',
    color: colors.text,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  reason: { alignSelf: 'stretch', color: colors.muted, fontSize: fontSize.tiny + 1, textAlign: 'center', lineHeight: 18 },
});
