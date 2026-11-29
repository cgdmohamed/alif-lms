import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from './ui/Typography';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { colors, elevation, fontSize, minTouch, motion, radius } from '../theme';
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
const PILL_HEIGHT = 72;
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
  const { width } = useWindowDimensions();
  const available = Math.max(MIN_TAB_WIDTH, width - SCREEN_INSET * 2 - 2);
  const tabWidth = Math.max(MIN_TAB_WIDTH, available / tabs.length);
  const contentWidth = tabWidth * tabs.length;
  const scrollable = contentWidth > available + 0.5;
  const activeIndex = active ? tabs.indexOf(active) : -1;
  const indicator = useRef(new Animated.Value(Math.max(0, activeIndex) * tabWidth)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      subscription?.remove();
    };
  }, []);

  useEffect(() => {
    if (activeIndex < 0) return;
    Animated.timing(indicator, {
      toValue: activeIndex * tabWidth,
      duration: reduceMotion ? 0 : motion.navigation,
      easing: Easing.bezier(0.2, 0.8, 0.2, 1),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [activeIndex, tabWidth, indicator, reduceMotion]);

  const content = (
    <View
      {...rtlViewProps}
      style={[styles.track, { width: contentWidth }]}
      accessibilityRole="tablist"
    >
      {activeIndex >= 0 ? (
        <Animated.View
          style={[
            styles.indicator,
            styles.indicatorRTL,
            {
              width: tabWidth - 8,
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
              { width: tabWidth },
              pressed && styles.pressed,
            ]}
          >
            <Icon
              name={TAB_ICONS[key]}
              size={24}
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
      <View style={styles.pill}>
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
    height: PILL_HEIGHT,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    overflow: 'hidden',
    ...elevation.floating,
  },
  scroll: { flex: 1 },
  scrollContent: { alignItems: 'center' },
  track: {
    height: PILL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  indicator: {
    position: 'absolute',
    top: 6,
    height: PILL_HEIGHT - 12,
    borderRadius: radius.pill,
    backgroundColor: colors.selected,
  },
  indicatorRTL: { right: 4 },
  tab: {
    minHeight: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  pressed: { transform: [{ scale: 0.96 }] },
  label: { fontSize: fontSize.tiny, fontWeight: '500' },
});
