import { StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { AchievementArtwork } from './LearningArtwork';
import { Icon } from '../Icon';
import { formatDate } from '../../api/client';
import type { Achievement } from '../../api/types';
import { colors, fontSize, radius, space } from '../../theme';

function achievementTitle(item: Achievement) {
  if (item.key === 'FIRST_LESSON') return 'أول إكمال';
  if (item.key === 'TEN_LESSONS') return 'إكمال عشرة عناصر تعليمية';
  return item.courseTitle ? `إكمال دورة: ${item.courseTitle}` : 'إكمال دورة';
}

export function AchievementList({ achievements, celebrate = false }: {
  achievements: Achievement[];
  celebrate?: boolean;
}) {
  return <View style={styles.panel}>
    <Text accessibilityRole="header" style={styles.title}>{celebrate ? 'إنجاز جديد' : 'إنجازاتك'}</Text>
    {celebrate ? <AchievementArtwork celebrate /> : null}
    {achievements.length ? achievements.map(item => <View key={item.key} style={styles.row}>
      <Icon name="trophy" size={24} color={colors.primary} />
      <View style={styles.copy}>
        <Text style={styles.label}>{achievementTitle(item)}</Text>
        <Text style={styles.date}>{formatDate(item.earnedAt)}</Text>
      </View>
    </View>) : <Text style={styles.date}>يظهر أول إنجاز بعد إكمال أول عنصر تعليمي.</Text>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { borderRadius: radius.hero, padding: space.lg, backgroundColor: colors.soft, gap: space.sm },
  title: { color: colors.deep, fontSize: fontSize.bodyLarge, fontWeight: '700', textAlign: 'right' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  copy: { flex: 1 },
  label: { color: colors.deep, fontSize: fontSize.body, textAlign: 'right' },
  date: { color: colors.muted, fontSize: fontSize.label, textAlign: 'right' },
});
