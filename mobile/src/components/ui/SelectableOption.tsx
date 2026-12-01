import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Typography';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { colors, fontSize, font, lineHeight, minTouch, radius, space } from '../../theme';

type OptionAnswerState = 'correct' | 'incorrect' | 'muted';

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
  answerState,
  style,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  role?: 'radio' | 'checkbox' | 'button' | 'tab';
  hint?: string;
  icon?: IconName;
  detail?: string;
  disabled?: boolean;
  /** Review colours after a quiz is submitted; never used while answering. */
  answerState?: OptionAnswerState;
  style?: StyleProp<ViewStyle>;
}) {
  const stateStyle =
    answerState === 'correct'
      ? localStyles.correct
      : answerState === 'incorrect'
        ? localStyles.incorrect
        : answerState === 'muted'
          ? localStyles.muted
          : null;
  const stateLabelStyle =
    answerState === 'correct'
      ? localStyles.labelCorrect
      : answerState === 'incorrect'
        ? localStyles.labelIncorrect
        : null;
  const markColor =
    answerState === 'correct'
      ? colors.success
      : answerState === 'incorrect'
        ? colors.danger
        : selected
          ? colors.primary
          : colors.muted;
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: role === 'radio' || role === 'checkbox' ? selected : undefined, selected, disabled }}
      aria-selected={role === 'tab' ? selected : undefined}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
      style={({ pressed }) => [
        localStyles.base,
        selected && localStyles.selected,
        stateStyle,
        pressed && !disabled && localStyles.pressed,
        disabled && localStyles.disabled,
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={18} color={markColor} /> : null}
      <View style={localStyles.textWrap}>
        <Text style={[localStyles.label, selected && localStyles.labelSelected, stateLabelStyle]}>
          {label}
        </Text>
        {detail ? <Text style={localStyles.detail}>{detail}</Text> : null}
      </View>
      {role === 'checkbox' ? (
        <View style={[localStyles.checkbox, selected && localStyles.checkboxSelected]}>{selected ? <Icon name="check" size={16} color={colors.surface} /> : null}</View>
      ) : role === 'radio' ? (
        <Icon
          name={selected ? 'check' : 'circle'}
          size={20}
          color={markColor}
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
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  checkboxSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  selected: { borderColor: colors.primary, backgroundColor: colors.selected },
  correct: { borderColor: colors.success, backgroundColor: colors.successLight },
  incorrect: { borderColor: colors.danger, backgroundColor: colors.dangerLight },
  muted: { opacity: 0.66 },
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
  labelSelected: { color: colors.primary, fontFamily: font.bold },
  labelCorrect: { color: colors.success, fontFamily: font.bold },
  labelIncorrect: { color: colors.danger, fontFamily: font.bold },
  detail: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
});
