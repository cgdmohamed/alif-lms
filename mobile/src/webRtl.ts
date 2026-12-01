import { I18nManager, Platform, type ViewProps, type ViewStyle } from 'react-native';

/**
 * React Native Web ignores I18nManager.forceRTL and needs an explicit `dir`
 * on the view that owns an RTL row. Native already uses forceRTL(true).
 * Cast keeps this cross-platform while the web-only prop stays out of native.
 */
export const rtlViewProps: ViewProps =
  Platform.OS === 'web' ? ({ dir: 'rtl' } as unknown as ViewProps) : {};

/** RN Web ignores forceRTL, but this app is Arabic RTL on every platform. */
export const appIsRTL = Platform.OS === 'web' || I18nManager.isRTL;

/** Keep codes, puzzle coordinates and time axes LTR inside the RTL app shell. */
export const ltrViewProps: ViewProps =
  Platform.OS === 'web' ? ({ dir: 'ltr' } as unknown as ViewProps) : {};
export const ltrLayoutStyle: ViewStyle | undefined =
  Platform.OS === 'web' ? undefined : { direction: 'ltr' };
