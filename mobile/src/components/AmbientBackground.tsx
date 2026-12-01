import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Defs, RadialGradient, Rect, Stop, Svg } from 'react-native-svg';
import { colors } from '../theme';

/**
 * Mobile signature background: white base with lavender at the top right,
 * 20% initial opacity fading by 90%. Rendered as a true radial SVG so the
 * native and web targets share the same treatment, edge-to-edge behind safe
 * areas. Decorative: never intercepts touches or appears in the a11y tree.
 */
export function AmbientBackground() {
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const nativeSizing = Platform.OS === 'android';
  return (
    <View
      style={styles.fill}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      onLayout={nativeSizing ? event => {
        const { width, height } = event.nativeEvent.layout;
        setViewport(previous => previous.width === width && previous.height === height
          ? previous
          : { width, height });
      } : undefined}
    >
      {(!nativeSizing || viewport.width > 0) && (
      <Svg
        key={nativeSizing ? `${viewport.width}:${viewport.height}` : 'ambient'}
        width={nativeSizing ? viewport.width : '100%'}
        height={nativeSizing ? viewport.height : '100%'}
        style={styles.fill}
      >
        <Defs>
          <RadialGradient id="alifMobileAmbient" cx="100%" cy="0%" r="100%">
            <Stop offset="0%" stopColor={colors.lavender} stopOpacity={0.2} />
            <Stop offset="90%" stopColor={colors.lavender} stopOpacity={0} />
            <Stop offset="100%" stopColor={colors.lavender} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#alifMobileAmbient)" />
      </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
  },
});
