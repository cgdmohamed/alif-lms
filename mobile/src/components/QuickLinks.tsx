import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './ui/Typography';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { colors, elevation, fontSize, minTouch, radius, space } from '../theme';

export type QuickLinkKey = 'quizzes' | 'assignments' | 'schedule' | 'live';

const LINKS: Array<{ key: QuickLinkKey; label: string; icon: IconName }> = [
  { key: 'quizzes', label: 'اختباراتي', icon: 'quiz' },
  { key: 'assignments', label: 'تكليفاتي', icon: 'assignment' },
  { key: 'schedule', label: 'جدولي', icon: 'schedule' },
  { key: 'live', label: 'لقاءاتي', icon: 'live' },
];

/** Compact row (not a second navigation card) that duplicates four bottom tabs. */
export function QuickLinks({ onNavigate }: { onNavigate: (key: QuickLinkKey) => void }) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <View style={localStyles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={collapsed ? 'إظهار الاختصارات' : 'إخفاء الاختصارات'}
        accessibilityState={{ expanded: !collapsed }}
        onPress={() => setCollapsed((value) => !value)}
        style={localStyles.toggle}
        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      >
        <Text style={localStyles.toggleText}>{collapsed ? 'اختصارات سريعة' : 'إخفاء الاختصارات'}</Text>
        <Icon name={collapsed ? 'chevronDown' : 'chevronUp'} size={16} color={colors.primary} />
      </Pressable>
      {!collapsed ? (
        <View style={localStyles.grid}>
          {LINKS.map((link) => (
            <Pressable
              key={link.key}
              accessibilityRole="button"
              accessibilityLabel={link.label}
              onPress={() => onNavigate(link.key)}
              style={localStyles.link}
              hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
            >
              <Icon name={link.icon} size={18} color={colors.primary} />
              <Text style={localStyles.label}>{link.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  wrap: {
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: space.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    ...elevation.soft,
  },
  toggle: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toggleText: { color: colors.primary, fontSize: fontSize.label, fontWeight: '500' },
  grid: { flexDirection: 'row', gap: space.sm },
  link: {
    flex: 1,
    minHeight: minTouch + 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    paddingHorizontal: space.xs,
    paddingVertical: space.sm,
  },
  label: { color: colors.deep, fontSize: fontSize.tiny, fontWeight: '500', textAlign: 'center' },
});
