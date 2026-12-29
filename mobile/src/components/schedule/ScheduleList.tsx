import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatScheduleDateTime, formatScheduleTime, scheduleBadge } from '../../api/schedule';
import type { LiveSessionStatus } from '../../api/types';
import { statusInfo } from '../../theme/status';
import { rtlViewProps } from '../../webRtl';
import { Badge } from '../ui';
import { Icon } from '../Icon';
import { Text } from '../ui/Typography';
import { colors, elevation, font, fontSize, lineHeight, minTouch, radius, space, styles } from '../../theme';
import { useResponsive } from '../../hooks/useResponsive';

/** One interactive row in a schedule list. Shared by upcoming, past and day views. */
export type ScheduleEntry = {
  id: string;
  /** Lecture or session name. */
  title: string;
  /** Course the lecture belongs to; replaces the school label in schedule lists. */
  courseName: string;
  /** Compact badge copy: day number and Arabic month from the scheduled date. */
  dayNumber: number;
  monthName: string;
  /** Full date/time kept for the card's accessible name. */
  dateLabel: string;
  /** Short visible clock time; the date badge already carries day and month. */
  timeLabel?: string;
  status: LiveSessionStatus;
  hasRecording?: boolean;
  /** False when no linked LIVE_RECORDING lesson exists yet. */
  recordingAvailable?: boolean;
  /** Omitted when the card is informational only (for example the live tab's card). */
  onPress?: () => void;
  /** Recording link target; falls back to the card press target. */
  onRecordingPress?: () => void;
  /** Join/manage buttons rendered above the card's press layer. */
  actions?: ReactNode;
  /** Selected-day cards use their watch button instead of this link. */
  showRecordingLink?: boolean;
  /** Optional inline metadata rendered below the main row. */
  footer?: ReactNode;
};

/** A single schedule card. LiveScreen's SessionCard reuses this exact layout. */
export function ScheduleCard({ entry }: { entry: ScheduleEntry }) {
  const { width, fontScale } = useResponsive();
  const stackedHead = width < 340 || fontScale > 1.3;
  const showCourse = entry.courseName !== entry.title;
  const label = `${entry.title}${showCourse ? `، الدورة ${entry.courseName}` : ''}، ${entry.dateLabel}، ${statusInfo(entry.status).label}`;
  const showRecording = entry.status === 'ENDED' && entry.hasRecording && entry.showRecordingLink !== false;
  return (
    <View style={localStyles.card}>
      {entry.onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="افتح تفاصيل الدورة"
          onPress={entry.onPress}
          style={({ pressed }) => [localStyles.cardPressLayer, pressed && localStyles.cardPressed]}
        />
      ) : (
        <View
          accessible
          accessibilityLabel={label}
          pointerEvents="none"
          style={localStyles.cardPressLayer}
        />
      )}
      <View style={localStyles.content} pointerEvents={entry.onPress ? 'none' : 'box-none'}>
        <View {...rtlViewProps} style={[localStyles.head, stackedHead && localStyles.headStacked]}>
          <View style={localStyles.dateBadge} accessible={false}>
            <Text style={localStyles.badgeDay} numberOfLines={1}>{entry.dayNumber.toLocaleString()}</Text>
            <Text style={localStyles.badgeMonth} numberOfLines={1}>{entry.monthName}</Text>
          </View>
          <View style={[localStyles.headCopy, stackedHead && localStyles.headCopyStacked]}>
            <Text style={localStyles.title} numberOfLines={2}>{entry.title}</Text>
            {showCourse ? <Text style={styles.tiny}>الدورة: {entry.courseName}</Text> : null}
            {entry.timeLabel ? (
              <View style={localStyles.timeRow}>
                <Icon name="clock" size={13} color={colors.muted} />
                <Text style={localStyles.time}>{entry.timeLabel}</Text>
              </View>
            ) : null}
          </View>
          <Badge status={entry.status} icon style={localStyles.badge} />
        </View>

        {entry.footer ? <View {...rtlViewProps} style={localStyles.footer}>{entry.footer}</View> : null}

        {entry.actions ? (
          <View {...rtlViewProps} style={localStyles.actions} pointerEvents="auto">{entry.actions}</View>
        ) : null}

        {showRecording ? (
          entry.recordingAvailable === false ? (
            <Text style={localStyles.fallback}>التسجيل متاح قريباً</Text>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`عرض تسجيل ${entry.title}`}
              accessibilityHint="افتح صفحة التسجيل"
              onPress={entry.onRecordingPress ?? entry.onPress}
              pointerEvents="auto"
              style={({ pressed }) => [localStyles.link, pressed && localStyles.pressed]}
            >
              <Icon name="video" size={16} color={colors.primary} />
              <Text style={localStyles.linkText}>عرض التسجيل</Text>
            </Pressable>
          )
        ) : null}
      </View>
    </View>
  );
}

/** Reusable RTL list of schedule cards. */
export function ScheduleList({
  entries,
  empty,
}: {
  entries: ScheduleEntry[];
  empty?: ReactNode;
}) {
  return (
    <View style={localStyles.list}>
      {entries.map((entry) => <ScheduleCard key={entry.id} entry={entry} />)}
      {entries.length === 0 && empty ? empty : null}
    </View>
  );
}

/** Convenience mapper for live sessions; screens can also build entries directly. */
export function sessionToEntry(
  session: {
    id: string;
    courseId: string;
    course?: { title: string };
    scheduledAt: string;
    status: LiveSessionStatus;
    hasRecording: boolean;
  },
  onPress?: () => void,
  actions?: ReactNode,
  showRecordingLink = true,
  recordingAvailable = true,
  onRecordingPress?: () => void,
): ScheduleEntry {
  const badge = scheduleBadge(session.scheduledAt);
  const title = session.course?.title ?? 'لقاء تعليمي';
  return {
    id: session.id,
    title,
    courseName: session.course?.title ?? '—',
    dayNumber: badge.dayNumber,
    monthName: badge.monthName,
    dateLabel: formatScheduleDateTime(session.scheduledAt),
    timeLabel: formatScheduleTime(session.scheduledAt),
    status: session.status,
    hasRecording: session.hasRecording,
    recordingAvailable,
    onPress,
    onRecordingPress,
    actions,
    showRecordingLink,
  };
}

const localStyles = StyleSheet.create({
  list: { gap: space.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.lg,
    ...elevation.soft,
  },
  cardPressLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  cardPressed: { backgroundColor: colors.selected, borderRadius: radius.lg, opacity: 0.7 },
  content: { gap: space.sm },
  pressed: { opacity: 0.75 },
  head: { flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', gap: space.md },
  headStacked: { flexWrap: 'wrap' },
  dateBadge: {
    width: 56,
    minHeight: 60,
    flexShrink: 0,
    borderRadius: radius.md,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDay: {
    fontFamily: font.bold,
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'center',
  },
  badgeMonth: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'center',
  },
  headCopy: { flex: 1, flexBasis: 0, minWidth: 0, gap: space.xs },
  headCopyStacked: { flexBasis: 140 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  time: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  badge: { alignSelf: 'flex-start', flexShrink: 0 },
  footer: { gap: space.xs },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  link: {
    minHeight: minTouch,
    paddingHorizontal: space.xs,
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  linkText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textAlign: 'right',
  },
  fallback: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
    alignSelf: 'flex-end',
  },
});
