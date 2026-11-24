import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { api } from '../api/client';
import type { LiveSession, Paginated, RtcToken } from '../api/types';
import { dateKey, dayLabel, MONTHS, WEEKDAYS, weekDays } from '../api/schedule';
import { useAuth } from '../auth/AuthProvider';
import { SessionCard } from '../components/SessionCard';
import { styles } from '../theme';

/** Weekly timetable with a selected day, plus upcoming and past session sections. */
export function ScheduleScreen({
  onJoin,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [anchor, setAnchor] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // The weekly timetable needs the full set, so request a larger server page.
      setSessions((await api<Paginated<LiveSession>>('/live/sessions?page=1&pageSize=100')).items);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل جدول اللقاءات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (session: LiveSession, action: 'start' | 'end') => {
    try {
      await api(`/live/sessions/${session.id}/${action}`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة اللقاء');
    }
  };

  const join = async (session: LiveSession) => {
    try {
      const token = await api<RtcToken>(`/live/sessions/${session.id}/token`, { method: 'POST' });
      onJoin(session, token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الحصول على توكن الانضمام');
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
      onChangeStatus={(item, action) => void changeStatus(item, action)}
      onJoin={(item) => void join(item)}
    />
  );

  const section = (title: string, items: LiveSession[], showDate: boolean, empty: string) => (
    <>
      <Text style={styles.sectionTitle}>{title}</Text>
      {items.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.text}>{empty}</Text>
        </View>
      ) : (
        items.map((session) => renderCard(session, showDate))
      )}
    </>
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={styles.title}>جدول اللقاءات</Text>
      <Text style={styles.muted}>اللقاءات مرتّبة حسب اليوم والوقت، مع القادمة منها والسابقة.</Text>

      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.button, styles.buttonSecondary, { paddingVertical: 8, paddingHorizontal: 12 }]}
            onPress={() => shiftWeek(-1)}
          >
            <Text style={styles.buttonSecondaryText}>السابق</Text>
          </TouchableOpacity>
          <Text style={styles.sectionTitle}>{MONTHS[anchor.getMonth()]} {anchor.getFullYear()}</Text>
          <TouchableOpacity
            style={[styles.button, styles.buttonSecondary, { paddingVertical: 8, paddingHorizontal: 12 }]}
            onPress={goToday}
          >
            <Text style={styles.buttonSecondaryText}>اليوم</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.button, styles.buttonSecondary, { paddingVertical: 8, paddingHorizontal: 12 }]}
            onPress={() => shiftWeek(1)}
          >
            <Text style={styles.buttonSecondaryText}>التالي</Text>
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 8 }}>
            {days.map((day) => {
              const key = dateKey(day);
              return (
                <TouchableOpacity
                  key={key}
                  style={[
                    styles.option,
                    { width: 76, alignItems: 'center' },
                    key === selectedDay && styles.optionSelected,
                  ]}
                  onPress={() => setSelectedDay(key)}
                >
                  <Text style={styles.tiny}>{WEEKDAYS[day.getDay()]}</Text>
                  <Text style={styles.sectionTitle}>{day.getDate()}</Text>
                  <Text style={styles.tiny}>{counts.get(key) ?? 0} لقاء</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      </View>

      {section(`لقاءات ${dayLabel(selectedDay)}`, selectedSessions, false, 'لا توجد لقاءات في هذا اليوم.')}
      {section('اللقاءات القادمة', upcoming, true, 'لا توجد لقاءات قادمة.')}
      {section('اللقاءات السابقة', past, true, 'لا توجد لقاءات سابقة.')}
    </ScrollView>
  );
}
