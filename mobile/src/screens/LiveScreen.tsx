import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Text } from 'react-native';
import { api } from '../api/client';
import type { LiveSession, Paginated, RtcToken } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { SessionCard } from '../components/SessionCard';
import { AppButton, ConfirmDialog, EmptyState, ErrorBanner } from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { styles } from '../theme';

const PAGE_SIZE = 10;

type StatusAction = { session: LiveSession; action: 'start' | 'end' };

export function LiveScreen({
  onJoin,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
}) {
  const { me } = useAuth();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [confirming, setConfirming] = useState<StatusAction | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (mode: 'initial' | 'more' | 'refresh' = 'initial') => {
      if (mode === 'more' && !hasMore) return;
      const targetPage = mode === 'more' ? page + 1 : 1;
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      if (mode === 'more') setLoadingMore(true);
      try {
        const result = await api<Paginated<LiveSession>>(
          `/live/sessions?page=${targetPage}&pageSize=${PAGE_SIZE}`,
        );
        setSessions((current) => (mode === 'more' ? [...current, ...result.items] : result.items));
        setPage(result.page);
        setHasMore(result.page < result.totalPages);
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [page, hasMore],
  );

  useEffect(() => {
    void load('initial');
    // Load the first page once; subsequent pages are fetched by the button below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyStatus = async () => {
    if (!confirming) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/live/sessions/${confirming.session.id}/${confirming.action}`, { method: 'POST' });
      setConfirming(null);
      await load('refresh');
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

  const initial = loading && sessions.length === 0;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.muted}>اللقاءات المتاحة لك حسب مدرستك وتراخيصها.</Text>

      <ErrorBanner error={error} fallback="تعذر تحميل اللقاءات" onRetry={() => void load('initial')} />

      {initial ? <DetailSkeleton rows={3} /> : null}

      {!initial && sessions.length === 0 && !error ? (
        <EmptyState
          icon="live"
          title="لا توجد لقاءات"
          reason="لا توجد لقاءات مجدولة لك حالياً، أو أنها خارج نطاق مدرستك."
          actionLabel="تحديث اللقاءات"
          onAction={() => void load('refresh')}
        />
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
          onChangeStatus={(item, action) => setConfirming({ session: item, action })}
          onJoin={(item) => void join(item)}
        />
      ))}

      {hasMore ? (
        <AppButton
          label={loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
          variant="secondary"
          busy={loadingMore}
          onPress={() => void load('more')}
        />
      ) : null}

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
