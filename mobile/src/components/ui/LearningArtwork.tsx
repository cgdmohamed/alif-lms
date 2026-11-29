import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { useReducedMotion } from './motion';
import { Arch, Sphere, Ring } from '../art/GeometricShapes';
import { Icon } from '../Icon';
import { colors, motion, space } from '../../theme';
import type { ComponentProps } from 'react';

export function AnimatedCounter({ value, style }: { value: number; style?: ComponentProps<typeof Text>['style'] }) {
  const reduced = useReducedMotion();
  const target = Number.isFinite(value) ? value : 0;
  const animated = useRef(new Animated.Value(target)).current;
  const [shown, setShown] = useState(target);
  useEffect(() => {
    const id = animated.addListener(({ value: next }) => setShown(Math.round(next)));
    return () => animated.removeListener(id);
  }, [animated]);
  useEffect(() => {
    if (reduced) { animated.setValue(target); setShown(target); return; }
    const run = Animated.timing(animated, { toValue: target, duration: motion.expressive, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [animated, reduced, target]);
  return <Text style={style}>{Number.isFinite(value) ? Math.round(reduced ? value : shown) : '—'}</Text>;
}

/** A result illustration, not a persistent badge or invented achievement. */
export function AchievementArtwork({ celebrate }: { celebrate: boolean }) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced || !celebrate) { scale.setValue(1); return; }
    scale.setValue(0.85);
    const run = Animated.timing(scale, { toValue: 1, duration: motion.expressive, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' });
    run.start();
    return () => run.stop();
  }, [celebrate, reduced, scale]);
  return <Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.art, { transform: [{ scale }] }]}>
    <Ring size={64} opacity={0.5} style={styles.ring} />
    <Arch size={48} opacity={0.8} style={styles.arch} />
    <Sphere size={24} style={styles.sphere} />
    <View style={styles.icon}><Icon name={celebrate ? 'trophy' : 'check'} size={28} color={colors.surface} /></View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  art: { width: 88, height: 88, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', left: 0, top: 0 },
  arch: { position: 'absolute', right: 0, bottom: 0 },
  sphere: { position: 'absolute', right: 0, top: 0 },
  icon: { padding: space.sm, backgroundColor: colors.primary, borderRadius: 16 },
});
