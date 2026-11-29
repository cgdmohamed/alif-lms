import { Pressable, StyleSheet, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import { Text } from './Typography';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, minTouch, radius, space } from '../../theme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'quiet';

/**
 * The single pressable used for text actions. Guarantees an accessible name,
 * button role, disabled/busy state and a >= 44dp target.
 */
export function AppButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  busy = false,
  icon,
  hint,
  accessibilityLabel,
  style,
  textStyle,
  testID,
}: {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  icon?: IconName;
  hint?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}) {
  const inactive = disabled || busy;
  const variantStyle =
    variant === 'secondary'
      ? localStyles.secondary
      : variant === 'danger'
        ? localStyles.danger
        : variant === 'quiet'
          ? localStyles.quiet
          : localStyles.primary;
  const textColor =
    variant === 'secondary' ? colors.primary : variant === 'danger' ? colors.danger : variant === 'quiet' ? colors.primary : '#fff';

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      style={({ pressed }) => [
        localStyles.base,
        variantStyle,
        pressed && !inactive && localStyles.pressed,
        inactive && localStyles.disabled,
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={18} color={textColor} /> : null}
      <Text style={[localStyles.text, { color: textColor }, textStyle]}>{label}</Text>
    </Pressable>
  );
}

const localStyles = StyleSheet.create({
  base: {
    minHeight: minTouch,
    borderRadius: radius.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  danger: { backgroundColor: colors.dangerLight, borderWidth: 1, borderColor: '#f5c6c0' },
  quiet: { backgroundColor: colors.primaryLight },
  text: { color: '#fff', fontWeight: 'bold', fontSize: fontSize.body, textAlign: 'center' },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
});
