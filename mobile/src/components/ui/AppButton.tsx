import {
  Animated,
  Pressable,
  StyleSheet,
  type GestureResponderEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { usePressFeedback } from './motion';
import { Text } from './Typography';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, minTouch, radius, space } from '../../theme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'quiet' | 'success';

/**
 * The single pressable used for text actions. Guarantees an accessible name,
 * button role, disabled/busy state and a >= 48dp target.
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
  onPress?: (event: GestureResponderEvent) => void;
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
  const feedback = usePressFeedback(inactive);
  const variantStyle =
    variant === 'secondary'
      ? localStyles.secondary
      : variant === 'danger'
        ? localStyles.danger
        : variant === 'quiet'
          ? localStyles.quiet
          : variant === 'success'
            ? localStyles.success
            : localStyles.primary;
  const textColor =
    variant === 'secondary'
      ? colors.primary
      : variant === 'danger'
        ? colors.danger
        : variant === 'quiet'
          ? colors.primary
          : '#fff';

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={feedback.onPressIn}
      onPressOut={feedback.onPressOut}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      style={({ pressed }) => [
        localStyles.base,
        variantStyle,
        pressed && !inactive && localStyles.pressed,
        inactive && localStyles.disabled,
        style,
      ]}
    >
      <Animated.View style={[localStyles.content, { transform: [{ scale: feedback.scale }] }]}>
        {icon ? <Icon name={icon} size={18} color={textColor} /> : null}
        <Text style={[localStyles.text, { color: textColor }, textStyle]}>{label}</Text>
      </Animated.View>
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
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, flexShrink: 1 },
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  danger: { backgroundColor: colors.dangerLight, borderWidth: 1, borderColor: '#f5c6c0' },
  quiet: { backgroundColor: colors.primaryLight },
  success: { backgroundColor: colors.success },
  text: { color: '#fff', fontWeight: 'bold', fontSize: fontSize.body, textAlign: 'center', flexShrink: 1 },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
});
