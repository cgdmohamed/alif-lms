import { forwardRef } from 'react';
import {
  StyleSheet,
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
function withFont(style?: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  if (flat.fontFamily) {
    return Object.values(font).some(family => family === flat.fontFamily)
      ? [style, { fontWeight: 'normal' }]
      : style;
  }
  const weight = flat.fontWeight == null ? '400' : String(flat.fontWeight);
  // Each Tajarib asset already contains its intended weight.
  return [style, { fontFamily: WEIGHT_FAMILY[weight] ?? font.regular, fontWeight: 'normal' }];
}

export const Text = forwardRef<TextInstance, TextProps>(function AlifText(
  { style, ...props },
  ref,
) {
  return <NativeText {...props} ref={ref} style={withFont(style)} />;
});

export const TextInput = forwardRef<TextInputInstance, TextInputProps>(function AlifTextInput(
  { style, ...props },
  ref,
) {
  return <NativeTextInput {...props} ref={ref} style={withFont(style)} />;
});
