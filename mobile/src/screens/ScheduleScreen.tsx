import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { api, getLiveSessionToken } from '../api/client';
import type { LiveSession, Paginated, RtcToken } from '../api/types';
import { dateKey, dayLabel } from '../api/schedule';
import { useAuth } from '../auth/AuthProvider';
import { MonthCalendar } from '../components/schedule/MonthCalendar';
import { ScheduleList, sessionToEntry } from '../components/schedule/ScheduleList';
import {
  byScheduledTime,
  canManageSession,
  classifySessions,
  resolveRecordingLessons,
} from '../components/schedule/sessionModel';
import { useScheduleNow } from '../components/schedule/useScheduleNow';
import { SessionActions } from '../components/live/SessionActions';
import { useSessionStatusChange } from '../components/live/useSessionStatusChange';
import { EmptyState, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, font, fontSize, lineHeight, space, styles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';
import { rtlViewProps } from '../webRtl';

/** Month timetable with a selected day and always-visible upcoming/past lists. */
export function ScheduleScreen({
  onJoin,
  onOpenCourse,
  onOpenLesson,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
  onOpenCourse: (courseId: string) => void;
  onOpenLesson: (courseId: string, lessonId: string) => void;
}) {
  const { me } = useAuth();
  const r = useResponsive();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [recordingLessons, setRecordingLessons] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [anchor, setAnchor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));
  const now = useScheduleNow();

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      // The timetable needs the full set, so request a larger server page.
      const page = await api<Paginated<LiveSession>>('/live/sessions?page=1&pageSize=100');
      const lessons = await resolveRecordingLessons(page.items);
      setSessions(page.items);
      setRecordingLessons(lessons);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reload = useCallback(() => load(true), [load]);
  const status = useSessionStatusChange({
    onApplied: reload,
    onError: setError,
    onClearError: () => setError(null),
  });

  const join = async (session: LiveSession) => {
    // Token issuance stamps attendance: only call it from an explicit join press.
    setError(null);
    try {
      const token = await getLiveSessionToken(session.id);
      onJoin(session, token);
    } catch (err) {
      setError(err);
    }
  };

  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const session of sessions) {
      const key = dateKey(new Date(session.scheduledAt));
      result.set(key, (result.get(key) ?? 0) + 1);
    }
    return result;
  }, [sessions]);

  const selectedSessions = sessions
    .filter((session) => dateKey(new Date(session.scheduledAt)) === selectedDay)
    .sort(byScheduledTime);

  const grouped = useMemo(() => classifySessions(sessions, now), [sessions, now]);
  // The selected-day list owns those sessions; never repeat them below it.
  const selectedIds = new Set(selectedSessions.map((session) => session.id));
  const upcoming = grouped.upcoming.filter((session) => !selectedIds.has(session.id));
  const past = grouped.past.filter((session) => !selectedIds.has(session.id));

  const todayKey = dateKey(new Date(now));
  const todaySelected = selectedDay === todayKey;

  const selectDay = (key: string) => {
    const [year, month, day] = key.split('-').map(Number);
    setAnchor(new Date(year, month - 1, day));
    setSelectedDay(key);
  };
  const shiftMonth = (delta: number) => {
    const target = new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(Number(selectedDay.split('-')[2]), lastDay));
    setAnchor(target);
    setSelectedDay(dateKey(target));
  };
  const goToday = () => {
    const today = new Date(now);
    setAnchor(today);
    setSelectedDay(dateKey(today));
  };

  const entryFor = (session: LiveSession) => {
    const recordingLessonId = recordingLessons[session.id];
    const actions = (
      <SessionActions
        session={session}
        now={now}
        canManage={canManageSession(me, session)}
        onChangeStatus={status.request}
        onJoin={(item) => void join(item)}
      />
    );
    return sessionToEntry(
      session,
      () => onOpenCourse(session.courseId),
      actions,
      true,
      Boolean(recordingLessonId),
      recordingLessonId ? () => onOpenLesson(session.courseId, recordingLessonId) : undefined,
    );
  };

  const selectedEntries = selectedSessions.map(entryFor);
  const upcomingEntries = upcoming.map(entryFor);
  const pastEntries = past.map(entryFor);

  const initial = loading && sessions.length === 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.container, r.content, !r.compact && centeredContent(r.split ? 1120 : 760)]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      keyboardShouldPersistTaps="handled"
    >
      <ErrorBanner error={error} fallback="تعذر تحميل جدول اللقاءات" onRetry={() => void load()} />

      {initial ? <DetailSkeleton rows={3} /> : null}

      <View {...rtlViewProps} style={r.split ? localStyles.calendarSplit : localStyles.calendarStack}>
      <View style={r.split && localStyles.calendarColumn}>
      <MonthCalendar
        anchor={anchor}
        selectedDay={selectedDay}
        counts={counts}
        onSelectDay={selectDay}
        onPreviousMonth={() => shiftMonth(-1)}
        onNextMonth={() => shiftMonth(1)}
        onToday={goToday}
      />
      </View>

      {!initial ? (
        <View style={[localStyles.section, r.split && localStyles.calendarColumn]}>
          <Text style={localStyles.sectionTitle} accessibilityRole="header">
            لقاءات يوم {dayLabel(selectedDay)} ({selectedSessions.length})
          </Text>
          <ScheduleList
            entries={selectedEntries}
            empty={
              <EmptyState
                icon="schedule"
                title="لا توجد لقاءات في هذا اليوم"
                reason="اختر يوماً آخر أو استعرض اللقاءات القادمة."
                actionLabel={todaySelected ? undefined : 'العودة إلى اليوم'}
                onAction={todaySelected ? undefined : goToday}
              />
            }
          />
        </View>
      ) : null}
      </View>

      <View style={localStyles.section}>
        <Text style={localStyles.sectionTitle} accessibilityRole="header">
          اللقاءات القادمة ({upcoming.length})
        </Text>
        <ScheduleList
          entries={upcomingEntries}
          empty={<EmptyState icon="live" title="لا توجد لقاءات قادمة" reason="لم يُجدوَل أي لقاء بعد هذا الوقت." />}
        />
      </View>

      <View style={localStyles.section}>
        <Text style={localStyles.sectionTitle} accessibilityRole="header">
          اللقاءات السابقة ({past.length})
        </Text>
        <ScheduleList
          entries={pastEntries}
          empty={<EmptyState icon="clock" title="لا توجد لقاءات سابقة" reason="ستظهر اللقاءات المنتهية هنا بعد انعقادها." />}
        />
      </View>

      {status.dialog}
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
  calendarSplit: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xl },
  calendarStack: { gap: space.xl },
  calendarColumn: { flex: 1, minWidth: 0 },
  section: { gap: space.sm },
  sectionTitle: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
});
