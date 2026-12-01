import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { motion } from '../../theme';
import { appIsRTL } from '../../webRtl';

const nativeDriver = Platform.OS !== 'web';
export const standardEasing = Easing.bezier(...motion.easing.standard);

export function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setReduced(query.matches);
      update();
      query.addEventListener('change', update);
      return () => query.removeEventListener('change', update);
    }
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active && !changed) setReduced(value);
    }).catch(() => undefined);
    return () => { active = false; subscription?.remove(); };
  }, []);
  return reduced;
}

/** Transform only visual contents; the accessible press target stays fixed. */
export function usePressFeedback(disabled = false) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const animate = (pressed: boolean) => {
    scale.stopAnimation();
    if (reduced || disabled) { scale.setValue(1); return; }
    Animated.timing(scale, {
      toValue: pressed ? motion.scale.press : 1,
      duration: motion.fast,
      easing: standardEasing,
      useNativeDriver: nativeDriver,
    }).start();
  };
  useEffect(() => {
    if (reduced || disabled) { scale.stopAnimation(); scale.setValue(1); }
    return () => scale.stopAnimation();
  }, [reduced, disabled, scale]);
  return { scale, onPressIn: () => animate(true), onPressOut: () => animate(false) };
}

export type ScreenEntryMode = 'tab' | 'push' | 'pop';

/**
 * Screen continuity without a second navigator:
 * - tab switches fade with a tiny vertical lift;
 * - stack pushes/pops slide horizontally, flipped for RTL;
 * - reduced motion and disabled chrome skip animation entirely.
 */
export function useScreenEntry(
  key: string,
  disabled = false,
  mode: ScreenEntryMode = 'tab',
) {
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const entry = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduced || disabled) { entry.setValue(1); return; }
    entry.setValue(0);
    const run = Animated.timing(entry, {
      toValue: 1,
      duration: motion.navigation,
      easing: standardEasing,
      useNativeDriver: nativeDriver,
    });
    run.start();
    return () => run.stop();
  }, [disabled, entry, key, mode, reduced]);

  const direction = appIsRTL ? -1 : 1;
  const horizontalFrom = mode === 'push' ? direction : mode === 'pop' ? -direction : 0;
  return {
    opacity: mode === 'tab'
      ? entry
      : entry.interpolate({ inputRange: [0, 1], outputRange: [motion.opacity.subtle, 1] }),
    transform: [
      {
        translateX: mode === 'tab'
          ? 0
          : entry.interpolate({ inputRange: [0, 1], outputRange: [horizontalFrom * width, 0] }),
      },
      {
        translateY: mode === 'tab'
          ? entry.interpolate({ inputRange: [0, 1], outputRange: [motion.translate.tab, 0] })
          : 0,
      },
    ],
  };
}

/** Crossfade filtered content in place; the list is never remounted. */
export function useCrossfade(value: string | number, disabled = false) {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(1)).current;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reduced || disabled) { opacity.setValue(1); return; }
    opacity.setValue(motion.opacity.dimmed);
    const run = Animated.timing(opacity, {
      toValue: 1,
      duration: motion.standard,
      easing: standardEasing,
      useNativeDriver: nativeDriver,
    });
    run.start();
    return () => run.stop();
  }, [disabled, opacity, reduced, value]);

  return { opacity };
}

/** Spring entrance for modal cards. */
export function useModalEntrance(visible: boolean) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(visible && !reduced ? 0 : 1)).current;

  useEffect(() => {
    if (!visible || reduced) { progress.setValue(1); return; }
    progress.setValue(0);
    const run = Animated.spring(progress, {
      toValue: 1,
      ...motion.spring.modal,
      useNativeDriver: nativeDriver,
    });
    run.start();
    return () => run.stop();
  }, [progress, reduced, visible]);

  return {
    opacity: progress,
    transform: [{
      scale: progress.interpolate({
        inputRange: [0, 1],
        outputRange: [motion.scale.modal, 1],
      }),
    }],
  };
}

/** One shared, low-contrast pulse for all initial-load skeletons. */
export function useSkeletonPulse() {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduced) { opacity.setValue(1); return; }
    const timing = (toValue: number) => Animated.timing(opacity, {
      toValue,
      duration: motion.standard,
      easing: standardEasing,
      useNativeDriver: nativeDriver,
    });
    const loop = Animated.loop(Animated.sequence([
      timing(motion.opacity.dimmed),
      timing(motion.opacity.visible),
    ]));
    loop.start();
    return () => loop.stop();
  }, [opacity, reduced]);

  return opacity;
}

/** A one-shot pop when a status first becomes active; never on initial mount. */
export function useStatusPulse(active: boolean) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const previous = useRef(active);

  useEffect(() => {
    const wasActive = previous.current;
    previous.current = active;
    if (!active || wasActive || reduced) { scale.setValue(1); return; }
    scale.setValue(motion.scale.status);
    const run = Animated.spring(scale, {
      toValue: 1,
      ...motion.spring.status,
      useNativeDriver: nativeDriver,
    });
    run.start();
    return () => run.stop();
  }, [active, reduced, scale]);

  return scale;
}
