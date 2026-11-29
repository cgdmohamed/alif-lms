import { StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { ProgressRing, ProgressBar } from './Progress';
import { AchievementArtwork } from './LearningArtwork';
import { colors, radius, space, fontSize } from '../../theme';

export function LearningPosition({ current, total }: { current: number; total: number }) {
  if (total <= 0 || current < 1 || current > total) return null;
  return <View style={styles.position}>
    <Text style={styles.label}>موضعك في المحتوى: {current} من {total}</Text>
    <ProgressBar value={current / total * 100} label="موضعك في ترتيب المحتوى، وليس نسبة الإنجاز" />
  </View>;
}

export function ResultSummary({ percent, earned, possible, correct, total }: {
  percent: number; earned: number; possible: number; correct: number; total: number;
}) {
  return <View style={styles.result} accessibilityLiveRegion="polite">
    <View style={styles.copy}>
      <View style={styles.heading}>
        <Text style={styles.title}>نتيجة المحاولة</Text></View>
      <Text style={styles.detail}>{correct} من {total} إجابات صحيحة</Text>
      <Text style={styles.detail}>{earned} من {possible} نقطة</Text>
    </View>
    <AchievementArtwork celebrate={possible > 0 && earned >= possible} />
    <ProgressRing value={percent} label="الدرجة" dark />
  </View>;
}

const styles = StyleSheet.create({
  position: { gap: space.sm, paddingVertical: space.sm },
  label: { color: colors.muted, fontSize: fontSize.label, textAlign: 'right' },
  result: { backgroundColor: colors.deep, borderRadius: radius.hero, padding: space.lg, gap: space.md,
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  copy: { flex: 1, minWidth: 120, gap: space.sm },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { color: colors.surface, fontSize: fontSize.bodyLarge, fontWeight: '700', flex: 1 },
  detail: { color: colors.neutral, fontSize: fontSize.label, textAlign: 'right' },
});
