import { Platform, type ViewProps } from 'react-native';

/**
 * React Native Web ignores I18nManager.forceRTL and needs an explicit `dir`
 * on the view that owns an RTL row. Native already uses forceRTL(true).
 * Cast keeps this cross-platform while the web-only prop stays out of native.
 */
export const rtlViewProps: ViewProps =
  Platform.OS === 'web' ? ({ dir: 'rtl' } as unknown as ViewProps) : {};
