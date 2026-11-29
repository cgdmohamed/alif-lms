import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useReducedMotion } from './ui/motion';
import { Text } from './ui/Typography';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { colors, elevation, minTouch, motion, radius } from '../theme';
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

const SCREEN_INSET = 16;
export function tabBarHeight(fontScale: number) {
  return Math.max(72, 40 + 32 * Math.max(1, fontScale));
}
const MIN_TAB_WIDTH = 48;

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
  const { width, fontScale } = useWindowDimensions();
  const height = tabBarHeight(fontScale);
  const available = Math.max(MIN_TAB_WIDTH, Math.min(width - SCREEN_INSET * 2, 480) - 16);
  const tabWidth = Math.max(MIN_TAB_WIDTH, 40 * Math.max(1, fontScale), available / tabs.length);
  const contentWidth = tabWidth * tabs.length;
  const scrollable = contentWidth > available + 0.5;
  const activeIndex = active ? tabs.indexOf(active) : -1;
  const indicator = useRef(new Animated.Value(Math.max(0, activeIndex) * tabWidth)).current;
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (activeIndex < 0) return;
    const animation = Animated.timing(indicator, {
      toValue: activeIndex * tabWidth,
      duration: reduceMotion ? 0 : motion.navigation,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => animation.stop();
  }, [activeIndex, tabWidth, indicator, reduceMotion]);

  const content = (
    <View
      {...rtlViewProps}
      style={[styles.track, { width: contentWidth, height }]}
      accessibilityRole="tablist"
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
    <View style={[styles.outer, { bottom: 12 + bottomInset }]}>
      <View style={[styles.pill, { height }]}>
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
    left: SCREEN_INSET,
    right: SCREEN_INSET,
    alignItems: 'center',
  },
  pill: {
    width: '100%',
    maxWidth: 480,
    paddingHorizontal: 8,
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
