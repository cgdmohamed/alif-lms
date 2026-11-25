import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { colors, fontSize, radius, space, styles } from '../theme';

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

const TAB_ICONS: Record<MobileTabKey, IconName> = {
  courses: 'course',
  quizzes: 'quiz',
  assignments: 'assignment',
  schedule: 'schedule',
  live: 'live',
  notifications: 'notifications',
  profile: 'profile',
};

const localStyles = StyleSheet.create({
  indicator: {
    height: 3,
    width: 26,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    marginBottom: space.xs,
  },
  indicatorSpace: { height: 3, marginBottom: space.xs },
  tabLabel: { fontSize: 11, fontWeight: '600' },
  tabLabelWrap: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  tabBadge: {
    minWidth: 18,
    minHeight: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
    paddingHorizontal: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // >= 12px, AA white-on-red, no longer a 9px numeral.
  tabBadgeText: { color: '#fff', fontSize: fontSize.tiny, fontWeight: 'bold' },
  tabContent: { alignItems: 'center', justifyContent: 'center', gap: 2 },
});

export function TabBar({
  tabs,
  active,
  onChange,
  unreadCounts,
  bottomInset = 0,
}: {
  tabs: readonly MobileTabKey[];
  active: MobileTabKey;
  onChange: (key: MobileTabKey) => void;
  unreadCounts?: Partial<Record<MobileTabKey, number>>;
  bottomInset?: number;
}) {
  return (
    <View style={[styles.tabBar, { paddingBottom: bottomInset || space.sm }]} accessibilityRole="tablist">
      {tabs.map((key) => {
        const isActive = key === active;
        const unread = unreadCounts?.[key] ?? 0;
        const label = MOBILE_TAB_TITLES[key];
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityLabel={unread > 0 ? `${label}، ${unread} إشعارات غير مقروءة` : label}
            accessibilityState={{ selected: isActive }}
            onPress={() => onChange(key)}
            hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
            style={[styles.tab, isActive && styles.tabActive]}
          >
            <View style={isActive ? localStyles.indicator : localStyles.indicatorSpace} />
            <View style={localStyles.tabContent}>
              <Icon
                name={TAB_ICONS[key]}
                size={20}
                color={isActive ? colors.primary : colors.muted}
              />
              <View style={localStyles.tabLabelWrap}>
                <Text style={[localStyles.tabLabel, { color: isActive ? colors.primary : colors.muted }]}>
                  {label}
                </Text>
                {unread > 0 ? (
                  <View style={localStyles.tabBadge}>
                    <Text style={localStyles.tabBadgeText}>
                      {unread > 99 ? '99+' : String(unread)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
