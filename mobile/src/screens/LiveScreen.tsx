import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { api } from '../api/client';
import type { LiveSession, RtcToken } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { SessionCard } from '../components/SessionCard';
import { styles } from '../theme';

export function LiveScreen({
  onJoin,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSessions(await api<LiveSession[]>('/live/sessions'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الجلسات');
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
      setError(err instanceof Error ? err.message : 'تعذر تغيير حالة الجلسة');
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

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}
    >
      <Text style={styles.title}>جلسات اللايف</Text>
      <Text style={styles.muted}>الجلسات المتاحة لك حسب مدرستك وتراخيصها.</Text>

      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
        </View>
      ) : null}

      {sessions.length === 0 && !loading ? (
        <View style={styles.card}>
          <Text style={styles.text}>لا توجد جلسات حالياً.</Text>
        </View>
      ) : null}

      {sessions.map((session) => (
        <SessionCard
          key={session.id}
          session={session}
          canManage={
            me?.id === session.instructorId ||
            me?.schoolRole === 'SCHOOL_ADMIN' ||
            me?.globalRole === 'PLATFORM_OWNER'
          }
          onChangeStatus={(item, action) => void changeStatus(item, action)}
          onJoin={(item) => void join(item)}
        />
      ))}
    </ScrollView>
  );
}
