import { StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { colors, radius, space } from '../../theme';

/** Initial-load placeholder. Refresh uses only the native spinner, never this. */
export function DetailSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <View
      style={localStyles.card}
      accessible
      accessibilityLabel="جارٍ التحميل"
      accessibilityLiveRegion="polite"
    >
      <View style={[localStyles.bar, { width: '65%', height: 18 }]} />
      <View style={[localStyles.bar, { width: '90%' }]} />
      {Array.from({ length: rows }).map((_, index) => (
        <View key={index} style={[localStyles.bar, { width: index % 2 ? '78%' : '94%' }]} />
      ))}
      <Text style={localStyles.label}>جارٍ تحميل البيانات...</Text>
    </View>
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
