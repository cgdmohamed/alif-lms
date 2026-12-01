import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { motion } from '../../theme';
import { standardEasing, useReducedMotion } from './motion';

/**
 * Shared expand/collapse motion. Height is measured from real content, so
 * scaled text and long Arabic copy are never clipped by a fixed dimension.
 */
export function Collapse({ expanded, children }: { expanded: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  const [measured, setMeasured] = useState<number | null>(null);
  const [mounted, setMounted] = useState(expanded);

  useEffect(() => {
    if (reduced) {
      progress.setValue(expanded ? 1 : 0);
      setMounted(expanded);
      return;
    }
    if (expanded) {
      setMounted(true);
      const run = Animated.timing(progress, {
        toValue: 1,
        duration: motion.standard,
        easing: standardEasing,
        useNativeDriver: false,
      });
      run.start();
      return () => run.stop();
    }
    const run = Animated.timing(progress, {
      toValue: 0,
      duration: motion.standard,
      easing: standardEasing,
      useNativeDriver: false,
    });
    run.start(({ finished }) => { if (finished) setMounted(false); });
    return () => run.stop();
  }, [expanded, progress, reduced]);

  if (!mounted) return null;

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          opacity: progress,
          height: measured === null
            ? undefined
            : progress.interpolate({ inputRange: [0, 1], outputRange: [0, measured] }),
        },
      ]}
      pointerEvents={expanded ? 'auto' : 'none'}
      accessibilityElementsHidden={!expanded}
      importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
    >
      <View onLayout={(event) => setMeasured(event.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: { overflow: 'hidden' },
});
