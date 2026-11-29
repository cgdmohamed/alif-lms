import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View, type TextInputInstance, type ViewProps } from 'react-native';
import { Text, TextInput } from '../ui/Typography';
import { colors, font, fontSize, lineHeight, minTouch, space } from '../../theme';

/**
 * Student access codes are always ALF-XXXX-XXXX. The two groups are separate
 * fields so students can read and enter the code in the same rhythm; pasting a
 * complete code still fills both groups in one move.
 */
const GROUP_LENGTH = 4;

function splitCode(value: string): [string, string] {
  const body = value
    .trim()
    .toUpperCase()
    .replace(/^ALF[-\s]*/, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, GROUP_LENGTH * 2);
  return [body.slice(0, GROUP_LENGTH), body.slice(GROUP_LENGTH, GROUP_LENGTH * 2)];
}

export function AccessCodeInput({
  value,
  onChange,
  onSubmit,
  disabled = false,
  invalid = false,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [groups, setGroups] = useState<[string, string]>(() => splitCode(value));
  const firstRef = useRef<TextInputInstance>(null);
  const secondRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    const next = splitCode(value);
    if (next[0] !== groups[0] || next[1] !== groups[1]) setGroups(next);
    // `value` is the single source of truth; local state only mirrors it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const commit = (next: [string, string]) => {
    setGroups(next);
    onChange(`ALF-${next[0]}-${next[1]}`);
  };

  const handleChange = (index: 0 | 1, text: string) => {
    const cleaned = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length > GROUP_LENGTH) {
      const body = /^ALF[-\s]/i.test(text.trim()) || cleaned.length === 11 ? cleaned.slice(3) : cleaned;
      const [first, second] = [body.slice(0, GROUP_LENGTH), body.slice(GROUP_LENGTH, GROUP_LENGTH * 2)];
      commit([first, second]);
      if (second.length === GROUP_LENGTH) secondRef.current?.focus();
      else if (first.length === GROUP_LENGTH) secondRef.current?.focus();
      return;
    }
    const next: [string, string] = index === 0 ? [cleaned, groups[1]] : [groups[0], cleaned];
    commit(next);
    if (index === 0 && cleaned.length === GROUP_LENGTH) secondRef.current?.focus();
  };

  const fieldStyle = [localStyles.field, invalid && localStyles.fieldInvalid, disabled && localStyles.fieldDisabled];
  const complete = groups[0].length === GROUP_LENGTH && groups[1].length === GROUP_LENGTH;

  const webDirection = Platform.OS === 'web' ? ({ dir: 'ltr' } as unknown as ViewProps) : {};
  return (
    <View {...webDirection} style={localStyles.row}
      accessibilityRole="group" accessibilityLabel="رمز الدخول بصيغة ALF-XXXX-XXXX">
      <View style={localStyles.prefix} accessible={false}>
        <Text style={localStyles.prefixText}>ALF</Text>
      </View>
      <Text style={localStyles.separator} accessible={false}>-</Text>
      <TextInput
        ref={firstRef}
        style={[fieldStyle, localStyles.group]}
        value={groups[0]}
        placeholder="XXXX"
        placeholderTextColor={colors.muted}
        maxLength={16}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        keyboardType="ascii-capable"
        editable={!disabled}
        returnKeyType="next"
        accessibilityLabel="المجموعة الأولى من رمز الدخول، أربعة أحرف"
        accessibilityHint="أدخل أول أربعة أحرف بعد ALF"
        accessibilityState={{ disabled }}
        onChangeText={(text) => handleChange(0, text)}
        onSubmitEditing={() => secondRef.current?.focus()}
      />
      <Text style={localStyles.separator} accessible={false}>-</Text>
      <TextInput
        ref={secondRef}
        style={[fieldStyle, localStyles.group]}
        value={groups[1]}
        placeholder="XXXX"
        placeholderTextColor={colors.muted}
        maxLength={16}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        keyboardType="ascii-capable"
        editable={!disabled}
        returnKeyType="go"
        blurOnSubmit
        accessibilityLabel="المجموعة الثانية من رمز الدخول، أربعة أحرف"
        accessibilityHint="أكمل آخر أربعة أحرف من رمز الدخول"
        accessibilityState={{ disabled }}
        onChangeText={(text) => handleChange(1, text)}
        onSubmitEditing={() => {
          if (complete) onSubmit?.();
        }}
        onKeyPress={(event) => {
          if (event.nativeEvent.key === 'Backspace' && groups[1].length === 0) firstRef.current?.focus();
        }}
      />
    </View>
  );
}

const localStyles = StyleSheet.create({
  row: {
    width: '100%',
    flexDirection: 'row',
    direction: 'ltr',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: space.sm,
  },
  prefix: {
    minHeight: minTouch,
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  prefixText: {
    fontFamily: font.medium,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '500',
    color: colors.primary,
    textAlign: 'left',
    writingDirection: 'ltr',
    letterSpacing: 1,
  },
  separator: {
    fontFamily: font.regular,
    fontSize: fontSize.bodyLarge,
    color: colors.muted,
  },
  field: {
    minHeight: minTouch + 12,
    borderBottomWidth: 2,
    borderBottomColor: colors.neutral,
    backgroundColor: 'transparent',
    color: colors.deep,
    fontSize: fontSize.title,
    lineHeight: lineHeight.title,
    fontWeight: '700',
    textAlign: 'center',
    writingDirection: 'ltr',
    paddingVertical: space.sm,
  },
  group: {
    flex: 1,
    minWidth: 0,
  },
  fieldInvalid: { borderBottomColor: colors.danger },
  fieldDisabled: { opacity: 0.5 },
});
