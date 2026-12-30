import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { Text } from '../components/ui/Typography';
import { api, getLiveSessionToken } from '../api/client';
import type { LiveSession, Paginated, RtcToken } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { SessionCard } from '../components/live/SessionCard';
import { useSessionStatusChange } from '../components/live/useSessionStatusChange';
import { byScheduledTime, canManageSession, classifySessions } from '../components/schedule/sessionModel';
import { useScheduleNow } from '../components/schedule/useScheduleNow';
import {
  AppButton,
  CollapsibleSection,
  EmptyState,
  ErrorBanner,
} from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, font, fontSize, lineHeight, space, styles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';

const PAGE_SIZE = 10;

export function LiveScreen({
  onJoin,
  onScroll,
}: {
  onJoin: (session: LiveSession, token: RtcToken) => void;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}) {
  const { me } = useAuth();
  const r = useResponsive();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const now = useScheduleNow();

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

  const reload = useCallback(() => load('refresh'), [load]);
  const status = useSessionStatusChange({
    onApplied: reload,
    onError: setError,
    onClearError: () => setError(null),
  });

  const join = async (session: LiveSession) => {
    // The token endpoint stamps attendance; issue it only on an explicit press.
    setError(null);
    try {
      const token = await getLiveSessionToken(session.id);
      onJoin(session, token);
    } catch (err) {
      setError(err);
    }
  };

  const initial = loading && sessions.length === 0;
  const grouped = useMemo(() => classifySessions(sessions, now), [sessions, now]);
  const current = useMemo(() => {
    const rank = (session: LiveSession) => (session.status === 'LIVE' ? 0 : 1);
    return [...grouped.live, ...grouped.upcoming].sort(
      (a, b) => rank(a) - rank(b) || byScheduledTime(a, b),
    );
  }, [grouped]);
  const past = grouped.past;

  const renderCard = (session: LiveSession) => (
    <SessionCard
      key={session.id}
      session={session}
      now={now}
      canManage={canManageSession(me, session)}
      onChangeStatus={status.request}
      onJoin={(item) => void join(item)}
    />
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.container, r.content, !r.compact && centeredContent(820)]}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />}
      keyboardShouldPersistTaps="handled"
    >
      <ErrorBanner error={error} fallback="تعذر تحميل اللقاءات" onRetry={() => void load('initial')} />

      {initial ? <DetailSkeleton rows={3} /> : null}

      {!initial && sessions.length === 0 && !error ? (
        <EmptyState
          icon="live"
          title="لا توجد لقاءات"
          reason="ستظهر لقاءاتك هنا عند جدولتها."
          actionLabel="تحديث اللقاءات"
          onAction={() => void load('refresh')}
        />
      ) : null}

      {current.length > 0 ? (
        <View style={localStyles.section}>
          <Text style={localStyles.sectionTitle} accessibilityRole="header">
            لقاءاتك القادمة والمباشرة ({current.length})
          </Text>
          {current.map(renderCard)}
        </View>
      ) : null}

      {past.length > 0 || initial ? (
        <CollapsibleSection title="اللقاءات السابقة" count={past.length}>
          {past.length === 0 ? (
            <EmptyState icon="clock" title="لا توجد لقاءات سابقة" reason="ستظهر اللقاءات المنتهية هنا بعد انعقادها." />
          ) : (
            <View style={localStyles.section}>{past.map(renderCard)}</View>
          )}
        </CollapsibleSection>
      ) : null}

      {hasMore ? (
        <AppButton
          label={loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
          variant="secondary"
          busy={loadingMore}
          onPress={() => void load('more')}
        />
      ) : null}

      {status.dialog}
    </ScrollView>
  );
}

const localStyles = StyleSheet.create({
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
