import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '../../api/client';
import { formatScheduleDateTime, formatScheduleTime, MONTHS, WEEKDAYS } from '../../api/schedule';
import type { LiveSession, Paginated } from '../../api/types';
import { statusInfo } from '../../theme/status';
import { rtlViewProps } from '../../webRtl';
import { Icon } from '../Icon';
import { Text } from '../ui/Typography';
import { EmptyState, ErrorBanner } from '../ui';
import {
  colors,
  font,
  fontSize,
  lineHeight,
  minTouch,
  radius,
  space,
  styles as themeStyles,
} from '../../theme';
import { classifySessions } from './sessionModel';
import { useScheduleNow } from './useScheduleNow';

const MAX_ITEMS = 3;

/** Compact home-screen preview of the next live meetings. Rows open the full timetable. */
export function UpcomingMeetings({ onOpenSchedule }: { onOpenSchedule: () => void }) {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const now = useScheduleNow();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // The server sorts by scheduledAt desc, so the nearest upcoming sessions
      // are on the first page. Reuse the same page size as the timetable.
      const result = await api<Paginated<LiveSession>>('/live/sessions?page=1&pageSize=100');
      setSessions(result.items);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const upcoming = useMemo(
    () => classifySessions(sessions, now).upcoming.slice(0, MAX_ITEMS),
    [sessions, now],
  );

  return (
    <View style={themeStyles.card}>
      <View {...rtlViewProps} style={localStyles.headerRow}>
        <Text style={localStyles.title} accessibilityRole="header">اللقاءات القادمة</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="عرض جدول اللقاءات"
          onPress={onOpenSchedule}
          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
          style={({ pressed }) => [localStyles.viewAll, pressed && localStyles.pressed]}
        >
          <Text style={localStyles.viewAllText}>عرض الكل</Text>
          <Icon name="forward" size={16} color={colors.primary} />
        </Pressable>
      </View>

      <ErrorBanner error={error} fallback="تعذر تحميل اللقاءات" onRetry={() => void load()} />

      {loading ? (
        <View style={localStyles.loading} accessible accessibilityLabel="جارٍ تحميل اللقاءات" accessibilityLiveRegion="polite">
          {[0, 1].map((row) => (
            <View key={row} style={[themeStyles.skeleton, localStyles.skeleton]} />
          ))}
        </View>
      ) : null}

      {!loading && !error && upcoming.length === 0 ? (
        <EmptyState
          icon="schedule"
          title="لا توجد لقاءات قادمة"
          reason="ستظهر هنا اللقاءات المحجوزة لك قريباً."
          actionLabel="افتح الجدول"
          onAction={onOpenSchedule}
        />
      ) : null}

      {!loading ? upcoming.map((session) => {
        const date = new Date(session.scheduledAt);
        const status = statusInfo(session.status);
        return (
          <Pressable
            key={session.id}
            accessibilityRole="button"
            accessibilityLabel={`${session.course?.title ?? 'لقاء'}، ${formatScheduleDateTime(session.scheduledAt)}، ${status.label}`}
            accessibilityHint="افتح جدول اللقاءات"
            onPress={onOpenSchedule}
            style={({ pressed }) => [localStyles.row, pressed && localStyles.pressed]}
          >
            <View style={localStyles.dateBadge} accessible={false}>
              <Text style={localStyles.day}>{date.getDate()}</Text>
              <Text style={localStyles.month}>{MONTHS[date.getMonth()]}</Text>
            </View>
            <View style={localStyles.copy}>
              <Text style={localStyles.course} numberOfLines={1}>{session.course?.title ?? 'لقاء تعليمي'}</Text>
              <View {...rtlViewProps} style={localStyles.metaRow}>
                <Text style={localStyles.meta}>{WEEKDAYS[date.getDay()]} · {formatScheduleTime(session.scheduledAt)}</Text>
                <View style={[localStyles.status, session.status === 'LIVE' && localStyles.statusLive]}>
                  <Text style={[localStyles.statusText, session.status === 'LIVE' && localStyles.statusLiveText]}>
                    {status.label}
                  </Text>
                </View>
              </View>
            </View>
            <Icon name="forward" size={16} color={colors.muted} />
          </Pressable>
        );
      }) : null}
    </View>
  );
}

const localStyles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  title: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  viewAll: {
    minHeight: minTouch,
    paddingHorizontal: space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  viewAllText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.primary,
    textAlign: 'right',
  },
  pressed: { opacity: 0.75 },
  loading: { gap: space.sm, paddingVertical: space.xs },
  skeleton: {
    height: 56,
    borderRadius: radius.sm,
    backgroundColor: colors.neutral,
  },
  row: {
    minHeight: minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xs,
    borderTopWidth: 1,
    borderTopColor: colors.neutral,
  },
  dateBadge: {
    width: 44,
    minHeight: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  day: {
    fontFamily: font.bold,
    fontSize: fontSize.section,
    lineHeight: lineHeight.section,
    fontWeight: '700',
    color: colors.primary,
    textAlign: 'center',
  },
  month: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'center',
  },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  course: {
    fontFamily: font.medium,
    fontSize: fontSize.body,
    lineHeight: lineHeight.body,
    color: colors.deep,
    textAlign: 'right',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: space.sm,
  },
  meta: {
    fontFamily: font.regular,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.muted,
    textAlign: 'right',
  },
  status: {
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.soft,
  },
  statusLive: { backgroundColor: colors.dangerLight },
  statusText: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    color: colors.primary,
    textAlign: 'center',
  },
  statusLiveText: { color: colors.danger },
});
