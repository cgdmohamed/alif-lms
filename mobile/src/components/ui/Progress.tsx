import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { Svg, Circle } from 'react-native-svg';
import { Text } from './Typography';
import { decorativeSvgProps } from '../svgAccessibility';
import { colors, motion, radius, space } from '../../theme';
import { standardEasing, useReducedMotion } from './motion';

export function normalizeProgress(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, value)) : null;
}

function useAnimatedProgress(value: number) {
  const reduced = useReducedMotion();
  const animation = useRef(new Animated.Value(value)).current;
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    const id = animation.addListener(({ value: current }) => setDisplay(current));
    return () => animation.removeListener(id);
  }, [animation]);
  useEffect(() => {
    if (reduced) { animation.setValue(value); setDisplay(value); return; }
    const run = Animated.timing(animation, {
      toValue: value, duration: motion.standard, easing: standardEasing,
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
  }, [animation, value, reduced]);
  return reduced ? value : display;
}

function RingValue({ value, label, dark }: { value: number; label: string; dark: boolean }) {
  const displayed = useAnimatedProgress(value);
  const circumference = 2 * Math.PI * 42;
  const ink = dark ? '#B8B7FF' : colors.primary;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value), text: `${Math.round(value)}%` }}
      style={styles.ring}>
      <View style={styles.dial}>
      <Svg width={100} height={100} viewBox="0 0 100 100" {...decorativeSvgProps}>
        <Circle cx={50} cy={50} r={42} stroke={dark ? colors.lavender : colors.selected} strokeOpacity={dark ? 0.35 : 1} strokeWidth={8} fill="none" />
        {displayed > 0 ? <Circle cx={50} cy={50} r={42} stroke={ink} strokeWidth={8} fill="none"
          strokeDasharray={[circumference, circumference]} strokeDashoffset={circumference * (1 - displayed / 100)}
          strokeLinecap="round" transform="rotate(-90 50 50)" /> : null}
      </Svg>
      <View pointerEvents="none" style={styles.dialCenter}><Text maxFontSizeMultiplier={1.3} style={[styles.ringValue, { color: dark ? colors.surface : colors.deep }]}>{Math.round(value)}%</Text></View>
      </View>
      <Text style={{ color: dark ? colors.neutral : colors.muted, textAlign: 'center' }}>{label}</Text>
    </View>
  );
}

export function ProgressRing({ value, label = 'التقدّم', dark = false }: { value: number | null | undefined; label?: string; dark?: boolean }) {
  const pct = normalizeProgress(value);
  return pct === null ? null : <RingValue value={pct} label={label} dark={dark} />;
}

function BarValue({ value, label, fillColor }: { value: number; label: string; fillColor: string }) {
  const displayed = useAnimatedProgress(value);
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 100, now: Math.round(value), text: `${Math.round(value)}%` }}
    style={styles.track}>
    <View style={[styles.fill, { backgroundColor: fillColor, width: `${Math.max(0, Math.min(100, displayed))}%` }]} />
  </View>;
}

export function ProgressBar({
  value,
  label = 'نسبة التقدّم',
  fillColor = colors.primary,
}: {
  value: number | null | undefined;
  label?: string;
  fillColor?: string;
}) {
  const pct = normalizeProgress(value);
  return pct === null ? null : <BarValue value={pct} label={label} fillColor={fillColor} />;
}

const styles = StyleSheet.create({
  ring: { alignItems: 'center', gap: space.xs },
  dial: { width: 100, height: 100, position: 'relative' },
  dialCenter: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  ringValue: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.selected, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.primary },
});
