import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, styles } from '../theme';

export const MOBILE_TAB_TITLES = {
  courses: 'الدورات',
  quizzes: 'اختبارات',
  assignments: 'تكليفات',
  schedule: 'الجدول',
  live: 'اللقاءات',
  notifications: 'الإشعارات',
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
  tabLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tabBadge: {
    minWidth: 16,
    borderRadius: 999,
    backgroundColor: colors.danger,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  tabBadgeText: { color: '#fff', fontSize: 9, fontWeight: 'bold' },
});

export function TabBar({
  tabs,
  active,
  onChange,
  unreadCounts,
}: {
  tabs: readonly MobileTabKey[];
  active: MobileTabKey;
  onChange: (key: MobileTabKey) => void;
  unreadCounts?: Partial<Record<MobileTabKey, number>>;
}) {
  return (
    <View style={styles.tabBar}>
      {tabs.map((key) => {
        const isActive = key === active;
        const unread = unreadCounts?.[key] ?? 0;
        return (
          <TouchableOpacity
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            style={[styles.tab, isActive && styles.tabActive]}
            onPress={() => onChange(key)}
          >
            <View style={isActive ? localStyles.indicator : localStyles.indicatorSpace} />
            <View style={localStyles.tabLabelWrap}>
              <Text
                style={[localStyles.tabLabel, { color: isActive ? colors.primary : colors.muted }]}
              >
                {MOBILE_TAB_TITLES[key]}
              </Text>
              {unread > 0 ? (
                <View style={localStyles.tabBadge}>
                  <Text style={localStyles.tabBadgeText}>
                    {unread > 99 ? '99+' : String(unread)}
                  </Text>
                </View>
              ) : null}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
