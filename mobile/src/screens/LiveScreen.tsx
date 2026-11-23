import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { api } from '../api/client';
import type { LiveSession, Paginated, RtcToken } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { SessionCard } from '../components/SessionCard';
import { styles } from '../theme';

const PAGE_SIZE = 10;

export function LiveScreen({
  onJoin,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async (reset = false) => {
    if (!reset && !hasMore) return;
    const targetPage = reset ? 1 : page + 1;
    if (reset) setLoading(true);
    else setLoadingMore(true);
    try {
      const result = await api<Paginated<LiveSession>>(
        `/live/sessions?page=${targetPage}&pageSize=${PAGE_SIZE}`,
      );
      setSessions((current) => (reset ? result.items : [...current, ...result.items]));
      setPage(result.page);
      setHasMore(result.page < result.totalPages);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الجلسات');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [page, hasMore]);

  useEffect(() => {
    void load(true);
    // Load the first page once; subsequent pages are fetched by the button below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeStatus = async (session: LiveSession, action: 'start' | 'end') => {
    try {
      await api(`/live/sessions/${session.id}/${action}`, { method: 'POST' });
      await load(true);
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
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load(true)} />}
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

      {hasMore ? (
        <TouchableOpacity
          style={[styles.button, styles.buttonSecondary]}
          disabled={loadingMore}
          onPress={() => void load()}
        >
          <Text style={styles.buttonSecondaryText}>
            {loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}
