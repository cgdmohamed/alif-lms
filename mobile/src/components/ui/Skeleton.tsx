import { Animated, StyleSheet } from 'react-native';
import { Text } from './Typography';
import { colors, radius, space } from '../../theme';
import { useSkeletonPulse } from './motion';

/** Initial-load placeholder. Refresh uses only the native spinner, never this. */
export function DetailSkeleton({ rows = 4 }: { rows?: number }) {
  const pulse = useSkeletonPulse();
  return (
    <Animated.View
      style={localStyles.card}
      accessible
      accessibilityLabel="جارٍ التحميل"
      accessibilityLiveRegion="polite"
    >
      <Animated.View style={[localStyles.bar, { width: '65%', height: 18, opacity: pulse }]} />
      <Animated.View style={[localStyles.bar, { width: '90%', opacity: pulse }]} />
      {Array.from({ length: rows }).map((_, index) => (
        <Animated.View
          key={index}
          style={[localStyles.bar, { width: index % 2 ? '78%' : '94%', opacity: pulse }]}
        />
      ))}
      <Text style={localStyles.label}>جارٍ تحميل البيانات...</Text>
    </Animated.View>
  );
}

const localStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.md,
  },
  bar: { height: 12, borderRadius: radius.xs, backgroundColor: '#e4e8ec' },
  label: { color: colors.muted, fontSize: 12, textAlign: 'right' },
});
