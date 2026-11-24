import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, styles } from '../theme';

export const MOBILE_TAB_TITLES = {
  courses: 'الدورات',
  quizzes: 'اختبارات',
  assignments: 'تكليفات',
  schedule: 'الجدول',
  live: 'اللقاءات',
  profile: 'حسابي',
} as const;

export type MobileTabKey = keyof typeof MOBILE_TAB_TITLES;

const localStyles = StyleSheet.create({
  indicator: {
    height: 3,
    width: 26,
    borderRadius: 999,
    backgroundColor: colors.primary,
    marginBottom: 3,
  },
  indicatorSpace: { height: 3, marginBottom: 3 },
  tabLabel: { fontSize: 11, fontWeight: '600' },
});

export function TabBar({
  tabs,
  active,
  onChange,
}: {
  tabs: readonly MobileTabKey[];
  active: MobileTabKey;
  onChange: (key: MobileTabKey) => void;
}) {
  return (
    <View style={styles.tabBar}>
      {tabs.map((key) => {
        const isActive = key === active;
        return (
          <TouchableOpacity
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            style={[styles.tab, isActive && styles.tabActive]}
            onPress={() => onChange(key)}
          >
            <View style={isActive ? localStyles.indicator : localStyles.indicatorSpace} />
            <Text style={[localStyles.tabLabel, { color: isActive ? colors.primary : colors.muted }]}>
              {MOBILE_TAB_TITLES[key]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
