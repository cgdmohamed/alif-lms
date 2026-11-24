import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, styles } from '../theme';

export type QuickLinkKey = 'quizzes' | 'assignments' | 'schedule' | 'live';

const LINKS: Array<{ key: QuickLinkKey; label: string }> = [
  { key: 'quizzes', label: 'اختباراتي' },
  { key: 'assignments', label: 'تكليفاتي' },
  { key: 'schedule', label: 'جدولي' },
  { key: 'live', label: 'لقاءاتي' },
];

const localStyles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  link: {
    flexBasis: '46%',
    minWidth: 120,
    backgroundColor: colors.primaryLight,
    borderRadius: 9,
    paddingVertical: 11,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  label: { color: colors.primary, fontWeight: 'bold', fontSize: 13, textAlign: 'center' },
});

export function QuickLinks({ onNavigate }: { onNavigate: (key: QuickLinkKey) => void }) {
  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>وصول سريع</Text>
      <View style={localStyles.grid}>
        {LINKS.map((link) => (
          <TouchableOpacity
            key={link.key}
            accessibilityRole="button"
            style={localStyles.link}
            onPress={() => onNavigate(link.key)}
          >
            <Text style={localStyles.label}>{link.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}
