import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { useReducedMotion } from './motion';
import { Arch, Capsule, Sphere, Ring, SoftCube, Triangle } from '../art/GeometricShapes';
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

/** A geometric illustration for confirmed learning results and milestones. */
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
    {celebrate ? <>
      <SoftCube size={24} style={styles.cube} />
      <Triangle size={24} style={styles.triangle} />
      <Capsule size={22} style={styles.capsule} />
    </> : null}
    <View style={styles.icon}><Icon name={celebrate ? 'trophy' : 'check'} size={28} color={colors.surface} /></View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  art: { width: 88, height: 88, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', left: 0, top: 0 },
  arch: { position: 'absolute', right: 0, bottom: 0 },
  sphere: { position: 'absolute', right: 0, top: 0 },
  cube: { position: 'absolute', left: 4, bottom: 8 },
  triangle: { position: 'absolute', right: 5, top: 18 },
  capsule: { position: 'absolute', left: 28, top: 0 },
  icon: { padding: space.sm, backgroundColor: colors.primary, borderRadius: 16 },
});
