import { Platform } from 'react-native';

export function svgAccessibility(label?: string) {
  if (Platform.OS === 'web') {
    return label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true };
  }
  return { accessible: Boolean(label), accessibilityLabel: label };
}

export const decorativeSvgProps = svgAccessibility();
