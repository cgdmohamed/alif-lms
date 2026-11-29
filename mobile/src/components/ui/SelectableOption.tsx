import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Typography';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, font, lineHeight, minTouch, radius, space } from '../../theme';

/** Shared choice control. Quiz answers use role=radio + checked state. */
export function SelectableOption({
  label,
  selected,
  onPress,
  role = 'radio',
  hint,
  icon,
  detail,
  disabled = false,
  style,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  role?: 'radio' | 'button' | 'tab';
  hint?: string;
  icon?: IconName;
  detail?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: role === 'radio' ? selected : undefined, selected, disabled }}
      aria-selected={role === 'tab' ? selected : undefined}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
      style={({ pressed }) => [
        localStyles.base,
        selected && localStyles.selected,
        pressed && !disabled && localStyles.pressed,
        disabled && localStyles.disabled,
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={18} color={selected ? colors.primary : colors.muted} /> : null}
      <View style={localStyles.textWrap}>
        <Text style={[localStyles.label, selected && localStyles.labelSelected]}>{label}</Text>
        {detail ? <Text style={localStyles.detail}>{detail}</Text> : null}
      </View>
      {role === 'radio' ? (
        <Icon
          name={selected ? 'check' : 'circle'}
          size={20}
          color={selected ? colors.primary : colors.muted}
        />
      ) : null}
    </Pressable>
  );
}

const localStyles = StyleSheet.create({
  base: {
    minHeight: minTouch,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    marginBottom: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  selected: { borderColor: colors.primary, backgroundColor: colors.selected },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
  textWrap: { flex: 1, gap: space.xs },
  label: {
    fontFamily: font.regular,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.deep,
    textAlign: 'right',
  },
  labelSelected: { color: colors.primary, fontWeight: '700' },
  detail: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
});
