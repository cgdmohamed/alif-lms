import { useEffect, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Platform, Pressable, StyleSheet, View, type TextInputInstance } from 'react-native';
import { ltrLayoutStyle, ltrViewProps } from '../../webRtl';
import { TextInput } from '../ui/Typography';
import { Icon } from '../Icon';
import { isValidStudentCode, normalizeStudentCode } from '../../auth/code';
import {
  colors,
  font,
  fontSize,
  lineHeight,
  minTouch,
  radius,
  space,
} from '../../theme';

/**
 * Student access codes are ALF-XXXX-XXXX. One centered line keeps the field
 * calm; the placeholder shows the format and paste fills it in one move.
 */
const MAX_LENGTH = 13; // ALF-XXXX-XXXX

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
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (value !== text) setText(value);
    // `value` is the single source of truth; local state only mirrors it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const commit = (next: string) => {
    setText(next);
    onChange(next);
  };

  const handleChange = (raw: string) => {
    const cleaned = raw
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, MAX_LENGTH);
    commit(cleaned);
  };

  const paste = async () => {
    if (disabled) return;
    try {
      const clipboard = await Clipboard.getStringAsync();
      if (!clipboard || !/[A-Za-z0-9]/.test(clipboard)) return;
      commit(normalizeStudentCode(clipboard));
      inputRef.current?.focus();
    } catch {
      // Clipboard permission denied or empty: leave the current code intact.
    }
  };

  // Web already gets the app-wide :focus-visible outline; adding a border ring
  // here would draw two outlines. Native keeps the token-based focus border.
  const fieldStyle = [
    localStyles.field,
    Platform.OS !== 'web' && focused && localStyles.fieldFocused,
    invalid && localStyles.fieldInvalid,
    disabled && localStyles.fieldDisabled,
  ];

  return (
    <View {...ltrViewProps} style={[localStyles.row, ltrLayoutStyle]}
      accessibilityRole="group" accessibilityLabel="رمز الدخول بصيغة ALF-XXXX-XXXX">
      <TextInput
        ref={inputRef}
        testID="student-access-code"
        style={fieldStyle}
        value={text}
        placeholder="ALF-XXXX-XXXX"
        placeholderTextColor={colors.muted}
        maxLength={MAX_LENGTH}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        keyboardType="ascii-capable"
        editable={!disabled}
        returnKeyType="go"
        blurOnSubmit
        textAlign="center"
        accessibilityLabel="رمز الدخول"
        accessibilityHint="أدخل رمز الدخول بصيغة ALF ثم ثمانية أحرف"
        accessibilityState={{ disabled }}
        onChangeText={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={() => {
          if (isValidStudentCode(text)) onSubmit?.();
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="لصق رمز الدخول من الحافظة"
        accessibilityHint="يملأ رمز الدخول من الحافظة"
        disabled={disabled}
        onPress={() => void paste()}
        style={({ pressed }) => [
          localStyles.paste,
          pressed && localStyles.pastePressed,
          disabled && localStyles.pasteDisabled,
        ]}
      >
        <Icon name="paste" size={22} color={colors.primary} />
      </Pressable>
    </View>
  );
}

const localStyles = StyleSheet.create({
  row: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  field: {
    flex: 1,
    minHeight: minTouch,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    borderRadius: radius.xs,
    backgroundColor: colors.surface,
    color: colors.deep,
    fontFamily: font.medium,
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: '500',
    textAlign: 'center',
    writingDirection: 'ltr',
    letterSpacing: 1.5,
    paddingVertical: space.xs,
    paddingHorizontal: space.sm,
  },
  fieldFocused: {
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.activeSurface,
  },
  fieldInvalid: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerLight,
  },
  fieldDisabled: {
    opacity: 0.5,
  },
  paste: {
    width: minTouch,
    height: minTouch,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.xs,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pastePressed: {
    backgroundColor: colors.activeSurface,
  },
  pasteDisabled: {
    opacity: 0.5,
  },
});
