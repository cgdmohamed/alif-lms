import { useEffect, useRef } from 'react';
import {
  Animated,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useResponsive } from '../hooks/useResponsive';
import { useReducedMotion } from './ui/motion';
import { Text } from './ui/Typography';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { colors, elevation, layout, minTouch, motion, radius } from '../theme';
import { rtlViewProps } from '../webRtl';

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

export function tabBarHeight(fontScale: number) {
  return Math.max(layout.tabMinHeight, 40 + 32 * Math.max(1, fontScale));
}
const MIN_TAB_WIDTH = minTouch;

/**
 * Solid-white floating navigation. Bottom destinations come from App.tsx's
 * role-aware list; header-only routes render no active pill here.
 */
export function TabBar({
  tabs,
  active,
  onChange,
  bottomInset = 0,
}: {
  tabs: readonly MobileTabKey[];
  active: MobileTabKey | null;
  onChange: (key: MobileTabKey) => void;
  bottomInset?: number;
}) {
  const { width, fontScale, compact } = useResponsive();
  const insets = useSafeAreaInsets();
  const maxWidth = compact ? layout.tabMaxWidth : 560;
  const height = tabBarHeight(fontScale);
  const available = Math.max(
    MIN_TAB_WIDTH,
    Math.min(width - insets.left - insets.right - layout.tabScreenInset * 2, maxWidth) - layout.tabInnerPadding * 2,
  );
  const tabWidth = Math.max(MIN_TAB_WIDTH, 40 * Math.max(1, fontScale), available / tabs.length);
  const contentWidth = tabWidth * tabs.length;
  const scrollable = contentWidth > available + 0.5;
  const activeIndex = active ? tabs.indexOf(active) : -1;
  const indicator = useRef(new Animated.Value(Math.max(0, activeIndex) * tabWidth)).current;
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (activeIndex < 0) return;
    if (reduceMotion) { indicator.setValue(activeIndex * tabWidth); return; }
    const animation = Animated.spring(indicator, {
      toValue: activeIndex * tabWidth,
      ...motion.spring.navigation,
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [activeIndex, indicator, reduceMotion, tabWidth]);

  const content = (
    <View
      {...rtlViewProps}
      style={[styles.track, { width: contentWidth, height }]}
      accessibilityRole="tablist"
      accessibilityLabel="التنقل الرئيسي"
    >
      {activeIndex >= 0 ? (
        <Animated.View
          style={[
            styles.indicator,
            styles.indicatorRTL,
            {
              width: tabWidth - 6,
              height: height - 16,
              transform: [{ translateX: Animated.multiply(indicator, -1) }],
            },
          ]}
        />
      ) : null}
      {tabs.map((key) => {
        const isActive = active !== null && key === active;
        const label = MOBILE_TAB_TITLES[key];
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: isActive }}
            aria-selected={isActive}
            onPress={() => onChange(key)}
            hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
            style={({ pressed }) => [
              styles.tab,
              { width: tabWidth, height: height - 16 },
              pressed && !reduceMotion && styles.pressed,
            ]}
          >
            <Icon
              name={TAB_ICONS[key]}
              size={22}
              color={isActive ? colors.primary : colors.muted}
            />
            <Text style={[styles.label, { color: isActive ? colors.primary : colors.muted }]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View style={[styles.outer, { bottom: layout.tabBottomGap + bottomInset }]}>
      <View style={[styles.pill, { height, maxWidth }]}>
        {scrollable ? (
          <ScrollView
            {...rtlViewProps}
            horizontal
            showsHorizontalScrollIndicator={false}
            bounces={false}
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
          >
            {content}
          </ScrollView>
        ) : (
          content
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: layout.tabScreenInset,
    right: layout.tabScreenInset,
    alignItems: 'center',
  },
  pill: {
    width: '100%',
    paddingHorizontal: layout.tabInnerPadding,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 0,
    ...elevation.floating,
  },
  scroll: { flex: 1, overflow: 'hidden' },
  scrollContent: { alignItems: 'center' },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  indicator: {
    position: 'absolute',
    top: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.selected,
  },
  indicatorRTL: { start: 3 },
  tab: {
    minHeight: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  pressed: { transform: [{ scale: 0.96 }] },
  label: { fontSize: 11, lineHeight: 16, fontWeight: '500', textAlign: 'center' },
});
