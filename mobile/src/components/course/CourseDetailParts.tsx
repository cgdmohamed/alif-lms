import type { ReactNode } from 'react';
import { Animated, Image, Pressable, StyleSheet, View } from 'react-native';
import { resolveMediaUrl } from '../../api/client';
import {
  colors,
  elevation,
  font,
  fontSize,
  lineHeight,
  minTouch,
  radius,
  space,
} from '../../theme';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { useStatusPulse } from '../ui/motion';
import { normalizeProgress, ProgressBar } from '../ui/Progress';
import { Text } from '../ui/Typography';

export type LearningItemStatus = 'completed' | 'inProgress' | 'available' | 'locked';

const STATUS_LABEL: Record<LearningItemStatus, string> = {
  completed: 'مكتمل',
  inProgress: 'قيد التعلّم',
  available: 'متاح',
  locked: 'مقفل',
};

export function CourseProgressBar({
  value,
  label = 'تقدّمك في الدورة',
}: {
  value: number | null | undefined;
  label?: string;
}) {
  const pct = normalizeProgress(value);
  if (pct === null) return null;
  return (
    <View style={localStyles.progress}>
      <View style={localStyles.progressHead}>
        <Text style={localStyles.progressLabel}>{label}</Text>
        <Text style={localStyles.progressValue}>{Math.round(pct)}%</Text>
      </View>
      <ProgressBar value={pct} label={label} />
    </View>
  );
}

export function CourseOverviewCard({
  title,
  coverUrl,
  instructorName,
  progress,
  hideTitle = false,
  onPress,
  accessibilityLabel,
}: {
  title: string;
  coverUrl?: string | null;
  instructorName?: string | null;
  progress: number | null | undefined;
  /** Detail routes already show the title in the app header. */
  hideTitle?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const cover = resolveMediaUrl(coverUrl);
  const body = (
    <View style={localStyles.overviewBody}>
      {cover ? (
        <Image source={{ uri: cover }} style={localStyles.overviewIcon} />
      ) : (
        <View style={[localStyles.overviewIcon, localStyles.overviewIconFallback]}>
          <Icon name="course" size={22} color={colors.primary} />
        </View>
      )}
      <View style={localStyles.overviewCopy}>
        {hideTitle ? null : (
          <Text style={localStyles.overviewTitle} numberOfLines={2}>
            {title}
          </Text>
        )}
        {instructorName ? (
          <Text style={localStyles.overviewInstructor} numberOfLines={1}>
            {instructorName}
          </Text>
        ) : null}
        <CourseProgressBar value={progress} />
      </View>
    </View>
  );

  if (!onPress) return <View style={localStyles.overviewCard}>{body}</View>;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint="افتح العنصر التالي"
      onPress={onPress}
      style={({ pressed }) => [
        localStyles.overviewCard,
        pressed && localStyles.pressed,
      ]}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
    >
      {body}
    </Pressable>
  );
}

export function CurriculumSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <View style={localStyles.curriculum}>
      <Text style={localStyles.curriculumTitle} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

export function UnitHeader({
  title,
  count,
  expanded,
  onPress,
}: {
  title: string;
  count: number;
  expanded: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={`${expanded ? 'طي' : 'توسيع'} ${title}`}
      onPress={onPress}
      style={({ pressed }) => [localStyles.unitHeader, pressed && localStyles.pressed]}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <View style={localStyles.unitAccent} />
      <View style={localStyles.unitCopy}>
        <Text style={localStyles.unitTitle} numberOfLines={2}>
          {title}
        </Text>
        <Text style={localStyles.unitCount}>{count} عناصر تعليمية</Text>
      </View>
      <Icon
        name={expanded ? 'chevronUp' : 'chevronDown'}
        size={18}
        color={colors.muted}
      />
    </Pressable>
  );
}

export function UnitContentCard({ children }: { children: ReactNode }) {
  return <View style={localStyles.unitCard}>{children}</View>;
}

export function LearningStatusIndicator({
  status,
  here = false,
}: {
  status: LearningItemStatus;
  here?: boolean;
}) {
  const label = here && status === 'inProgress' ? 'أنت هنا' : STATUS_LABEL[status];
  const color =
    status === 'completed'
      ? colors.success
      : status === 'inProgress'
        ? colors.primary
        : colors.muted;
  const pulse = useStatusPulse(status === 'completed' || status === 'inProgress');
  return (
    <View style={localStyles.status}>
      <Animated.View
        style={[
          localStyles.statusDot,
          status === 'completed' && localStyles.statusCompleted,
          status === 'inProgress' && localStyles.statusInProgress,
          status === 'locked' && localStyles.statusLocked,
          { transform: [{ scale: pulse }] },
        ]}
      >
        {status === 'completed' ? (
          <Icon name="check" size={12} color={colors.success} />
        ) : status === 'inProgress' ? (
          <View style={localStyles.statusCore} />
        ) : status === 'locked' ? (
          <Icon name="lock" size={11} color={colors.muted} />
        ) : null}
      </Animated.View>
      <Text style={[localStyles.statusLabel, { color }]}>{label}</Text>
    </View>
  );
}

export function LearningItemRow({
  icon,
  title,
  meta,
  status,
  highlighted = false,
  here = false,
  divided = false,
  accessibilityLabel,
  accessibilityHint,
  onPress,
}: {
  icon: IconName;
  title: string;
  meta?: string | null;
  status: LearningItemStatus;
  highlighted?: boolean;
  here?: boolean;
  divided?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress: () => void;
}) {
  const muted = status === 'locked';
  const statusLabel = here && status === 'inProgress' ? 'أنت هنا' : STATUS_LABEL[status];
  const label = `${title}، ${statusLabel}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: highlighted }}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [
        localStyles.itemRow,
        highlighted && localStyles.itemHighlight,
        divided && localStyles.itemDivider,
        pressed && localStyles.pressed,
      ]}
      hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
    >
      <View style={[localStyles.itemIcon, muted && localStyles.itemIconLocked]}>
        <Icon name={icon} size={19} color={muted ? colors.muted : colors.primary} />
      </View>
      <View style={localStyles.itemCopy}>
        <Text style={[localStyles.itemTitle, muted && localStyles.mutedText]} numberOfLines={2}>
          {title}
        </Text>
        {meta ? (
          <Text style={[localStyles.itemMeta, muted && localStyles.mutedText]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <LearningStatusIndicator status={status} here={here} />
    </Pressable>
  );
}

const localStyles = StyleSheet.create({
  overviewCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.md,
    padding: space.md,
    ...elevation.soft,
  },
  overviewBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  overviewIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    resizeMode: 'cover',
  },
  overviewIconFallback: {
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overviewCopy: { flex: 1, gap: 2 },
  overviewTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  overviewInstructor: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.muted,
    textAlign: 'right',
  },
  progress: { gap: space.xs, marginTop: space.xs },
  progressHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  progressLabel: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  progressValue: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    writingDirection: 'ltr',
  },
  curriculum: { gap: space.md },
  curriculumTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  unitHeader: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  unitAccent: {
    width: 4,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  unitCopy: { flex: 1, gap: 1 },
  unitTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.bodyLarge,
    lineHeight: lineHeight.bodyLarge,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  unitCount: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  unitCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.neutral,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  itemRow: {
    minHeight: minTouch + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
  },
  itemHighlight: { backgroundColor: colors.activeSurface },
  itemDivider: { borderBottomWidth: 1, borderBottomColor: colors.neutral },
  itemIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemIconLocked: { backgroundColor: colors.inactiveSurface },
  itemCopy: { flex: 1, gap: 2 },
  itemTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  itemMeta: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  mutedText: { color: colors.inactiveInk },
  status: { minWidth: 62, alignItems: 'center', gap: 2 },
  statusDot: {
    width: 20,
    height: 20,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.neutral,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusCompleted: {
    backgroundColor: colors.successLight,
    borderColor: colors.successLight,
  },
  statusInProgress: { borderWidth: 2, borderColor: colors.primary },
  statusLocked: {
    backgroundColor: colors.inactiveSurface,
    borderColor: colors.inactiveSurface,
  },
  statusCore: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.primary },
  statusLabel: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    textAlign: 'center',
  },
  pressed: { opacity: 0.82 },
});
