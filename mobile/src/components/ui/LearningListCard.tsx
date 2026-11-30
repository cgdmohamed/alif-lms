import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, elevation, fontSize, font, layout, minTouch, radius, space } from '../../theme';
import { rtlViewProps } from '../../webRtl';

/**
 * Shared V2 row for real student learning lists (quizzes and assignments).
 * The whole card is one semantic control: badges and metadata never nest a
 * second pressable, so keyboard and screen-reader focus stay unambiguous.
 */
export function LearningListCard({
  icon,
  title,
  lines,
  badges,
  actionLabel,
  accessibilityLabel,
  accessibilityHint,
  onPress,
}: {
  icon: IconName;
  title: string;
  lines: string[];
  badges?: ReactNode;
  actionLabel: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      {...rtlViewProps}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint ?? actionLabel}
      onPress={onPress}
      style={({ pressed }) => [localStyles.card, pressed && localStyles.pressed]}
    >
      <View style={localStyles.iconWrap}>
        <Icon name={icon} size={24} color={colors.primary} />
      </View>
      <View style={localStyles.body}>
        <Text style={localStyles.title} numberOfLines={2}>
          {title}
        </Text>
        {lines.filter(Boolean).map((line) => (
          <Text key={line} style={localStyles.line}>
            {line}
          </Text>
        ))}
        <View style={localStyles.footer}>
          <View style={localStyles.badges}>{badges}</View>
          <View style={localStyles.action}>
            <Text style={localStyles.actionText}>{actionLabel}</Text>
            <Icon name="forward" size={16} color={colors.primary} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const localStyles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.md,
    minHeight: minTouch + 40,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    marginBottom: space.md,
    ...elevation.soft,
  },
  pressed: { transform: [{ scale: 0.98 }] },
  iconWrap: {
    width: layout.cardIconSize,
    height: layout.cardIconSize,
    borderRadius: radius.md,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: space.xs },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: 25,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  line: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: 21,
    color: colors.muted,
    textAlign: 'right',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    marginTop: space.xs,
  },
  badges: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs, flexShrink: 1 },
  action: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  actionText: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    fontWeight: '600',
    color: colors.primary,
  },
});
