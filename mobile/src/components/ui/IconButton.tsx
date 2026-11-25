import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, minTouch, radius } from '../../theme';

/** Icon-only control: the label is mandatory so TalkBack/VoiceOver never hear an unlabeled button. */
export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  busy = false,
  tone = 'primary',
  size = 20,
  /** Light tone for use on the green header. */
  light = false,
  style,
  hint,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: 'primary' | 'danger' | 'muted';
  /** White icon for the green header. */
  light?: boolean;
  size?: number;
  style?: StyleProp<ViewStyle>;
  hint?: string;
}) {
  const color = light
    ? '#ffffff'
    : tone === 'danger'
      ? colors.danger
      : tone === 'muted'
        ? colors.muted
        : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={({ pressed }) => [
        localStyles.base,
        { borderColor: color },
        pressed && !disabled && localStyles.pressed,
        (disabled || busy) && localStyles.disabled,
        style,
      ]}
    >
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  );
}

const localStyles = StyleSheet.create({
  base: {
    minWidth: minTouch,
    minHeight: minTouch,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
});
