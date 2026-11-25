import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { api } from '../api/client';
import type { LiveSession, Paginated, RtcToken } from '../api/types';
import { dateKey, dayLabel, MONTHS, WEEKDAYS, weekDays } from '../api/schedule';
import { useAuth } from '../auth/AuthProvider';
import { SessionCard } from '../components/SessionCard';
import {
  CollapsibleSection,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  IconButton,
  SelectableOption,
} from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { styles } from '../theme';

type StatusAction = { session: LiveSession; action: 'start' | 'end' };

/** Weekly timetable with a primary selected day and collapsible extra lists. */
export function ScheduleScreen({
  onJoin,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [anchor, setAnchor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));
  const [confirming, setConfirming] = useState<StatusAction | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      // The weekly timetable needs the full set, so request a larger server page.
      setSessions((await api<Paginated<LiveSession>>('/live/sessions?page=1&pageSize=100')).items);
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

  const applyStatus = async () => {
    if (!confirming) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/live/sessions/${confirming.session.id}/${confirming.action}`, { method: 'POST' });
      setConfirming(null);
      await load(true);
    } catch (err) {
      setError(err);
      setConfirming(null);
    } finally {
      setBusy(false);
    }
  };

  const join = async (session: LiveSession) => {
    setError(null);
    try {
      const token = await api<RtcToken>(`/live/sessions/${session.id}/token`, { method: 'POST' });
      onJoin(session, token);
    } catch (err) {
      setError(err);
    }
  };

  const days = useMemo(() => weekDays(anchor), [anchor]);
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const session of sessions) {
      const key = dateKey(new Date(session.scheduledAt));
      result.set(key, (result.get(key) ?? 0) + 1);
    }
    return result;
  }, [sessions]);

  const byTime = (a: LiveSession, b: LiveSession) =>
    new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
  const selectedSessions = sessions
    .filter((session) => dateKey(new Date(session.scheduledAt)) === selectedDay)
    .sort(byTime);
  const now = Date.now();
  const upcoming = sessions
    .filter((session) => new Date(session.scheduledAt).getTime() >= now || session.status === 'LIVE')
    .sort(byTime);
  const past = sessions
    .filter((session) => new Date(session.scheduledAt).getTime() < now && session.status !== 'LIVE')
    .sort((a, b) => byTime(b, a));

  const shiftWeek = (delta: number) => {
    const next = new Date(anchor);
    next.setDate(next.getDate() + delta * 7);
    setAnchor(next);
    setSelectedDay(dateKey(next));
  };
  const goToday = () => {
    const today = new Date();
    setAnchor(today);
    setSelectedDay(dateKey(today));
  };

  const renderCard = (session: LiveSession, showDate: boolean) => (
    <SessionCard
      key={session.id}
      session={session}
      showDate={showDate}
      canManage={
        me?.id === session.instructorId ||
        me?.schoolRole === 'SCHOOL_ADMIN' ||
        me?.globalRole === 'PLATFORM_OWNER'
      }
      onChangeStatus={(item, action) => setConfirming({ session: item, action })}
      onJoin={(item) => void join(item)}
    />
  );

  const initial = loading && sessions.length === 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.muted}>اختر يوماً لعرض لقاءاته. القادمة والسابقة متاحتان أدناه عند الحاجة.</Text>

      <ErrorBanner error={error} fallback="تعذر تحميل جدول اللقاءات" onRetry={() => void load()} />

      {initial ? <DetailSkeleton rows={3} /> : null}

      <View style={styles.card}>
        <View style={styles.row}>
          <IconButton icon="back" label="الأسبوع السابق" onPress={() => shiftWeek(-1)} />
          <Text style={styles.sectionTitle}>
            {MONTHS[anchor.getMonth()]} {anchor.getFullYear()}
          </Text>
          <IconButton icon="refresh" label="العودة إلى اليوم" onPress={goToday} />
          <IconButton icon="forward" label="الأسبوع التالي" onPress={() => shiftWeek(1)} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 8 }}>
            {days.map((day) => {
              const key = dateKey(day);
              return (
                <SelectableOption
                  key={key}
                  label={`${WEEKDAYS[day.getDay()]} ${day.getDate()}`}
                  detail={`${counts.get(key) ?? 0} لقاء`}
                  selected={key === selectedDay}
                  onPress={() => setSelectedDay(key)}
                  style={{ width: 92, marginBottom: 0 }}
                />
              );
            })}
          </View>
        </ScrollView>
      </View>

      {!initial ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.sectionTitle}>لقاءات {dayLabel(selectedDay)}</Text>
          {selectedSessions.length === 0 ? (
            <EmptyState
              icon="schedule"
              title="لا توجد لقاءات في هذا اليوم"
              reason="اختر يوماً آخر من الأسبوع، أو عرض اللقاءات القادمة أدناه."
              actionLabel="العودة إلى اليوم"
              onAction={goToday}
            />
          ) : (
            selectedSessions.map((session) => renderCard(session, false))
          )}
        </View>
      ) : null}

      <CollapsibleSection title="اللقاءات القادمة" count={upcoming.length}>
        {upcoming.length === 0 ? (
          <EmptyState icon="live" title="لا توجد لقاءات قادمة" reason="لم يُجدوَل أي لقاء بعد هذا الوقت." />
        ) : (
          upcoming.map((session) => renderCard(session, true))
        )}
      </CollapsibleSection>

      <CollapsibleSection title="اللقاءات السابقة" count={past.length}>
        {past.length === 0 ? (
          <EmptyState icon="clock" title="لا توجد لقاءات سابقة" reason="ستظهر اللقاءات المنتهية هنا بعد انعقادها." />
        ) : (
          past.map((session) => renderCard(session, true))
        )}
      </CollapsibleSection>

      <ConfirmDialog
        visible={Boolean(confirming)}
        title={confirming?.action === 'end' ? 'إنهاء اللقاء؟' : 'بدء اللقاء؟'}
        message={
          confirming?.action === 'end'
            ? 'سيتوقف اللقاء فوراً ولن يتمكن الطلاب من الانضمام إليه.'
            : 'سيبدأ اللقاء الآن ويصبح متاحاً للطلاب للانضمام.'
        }
        consequence={`اللقاء: ${confirming?.session.course?.title ?? 'لقاء مباشر'}`}
        destructive={confirming?.action === 'end'}
        confirmLabel={confirming?.action === 'end' ? 'إنهاء اللقاء' : 'بدء اللقاء'}
        busy={busy}
        onConfirm={() => void applyStatus()}
        onCancel={() => setConfirming(null)}
      />
    </ScrollView>
  );
}
