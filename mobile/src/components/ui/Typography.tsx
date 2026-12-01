import { forwardRef } from 'react';
import {
  StyleSheet,
  I18nManager,
  Platform,
  Text as NativeText,
  TextInput as NativeTextInput,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextInstance,
  type TextProps,
  type TextStyle,
} from 'react-native';
import { font } from '../../theme';

const WEIGHT_FAMILY: Record<string, string> = {
  '300': font.light,
  light: font.light,
  '400': font.regular,
  normal: font.regular,
  '500': font.medium,
  medium: font.medium,
  '600': font.medium,
  semibold: font.medium,
  '700': font.bold,
  bold: font.bold,
  '800': font.black,
  '900': font.black,
  black: font.black,
};

/**
 * Resolves a real Tajarib face from the declared fontWeight. An explicit
 * fontFamily always wins, so intentional exceptions (for example technical
 * monospace details) are preserved.
 */
function withFont(style?: StyleProp<TextStyle>, paragraph = false): StyleProp<TextStyle> {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  // Fabric interprets Android paragraph alignment as leading/trailing in RTL.
  // Our styles specify physical edges so Latin IDs and Arabic headings stay aligned.
  const textAlign = paragraph && Platform.OS === 'android' && I18nManager.isRTL
    ? flat.textAlign === 'right' ? 'left' : flat.textAlign === 'left' ? 'right' : undefined
    : undefined;
  const alignment: TextStyle | undefined = textAlign ? { textAlign } : undefined;
  if (flat.fontFamily) {
    return Object.values(font).some(family => family === flat.fontFamily)
      ? [style, { fontWeight: 'normal' }, alignment]
      : [style, alignment];
  }
  const weight = flat.fontWeight == null ? '400' : String(flat.fontWeight);
  // Each Tajarib asset already contains its intended weight.
  return [style, { fontFamily: WEIGHT_FAMILY[weight] ?? font.regular, fontWeight: 'normal' }, alignment];
}

export const Text = forwardRef<TextInstance, TextProps>(function AlifText(
  { style, ...props },
  ref,
) {
  return <NativeText {...props} ref={ref} style={withFont(style, true)} />;
});

export const TextInput = forwardRef<TextInputInstance, TextInputProps>(function AlifTextInput(
  { style, ...props },
  ref,
) {
  return <NativeTextInput {...props} ref={ref} style={withFont(style)} />;
});
