import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/ui/Typography';
import { api, getLiveSessionToken } from '../api/client';
import type { LiveSession, Paginated, RtcToken } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { SessionCard } from '../components/SessionCard';
import { Icon } from '../components/Icon';
import {
  AppButton,
  CollapsibleSection,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
} from '../components/ui';
import { DetailSkeleton } from '../components/ui/Skeleton';
import {
  colors,
  font,
  fontSize,
  lineHeight,
  radius,
  space,
  styles,
} from '../theme';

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
      const token = await getLiveSessionToken(session.id);
      onJoin(session, token);
    } catch (err) {
      setError(err);
    }
  };

  const initial = loading && sessions.length === 0;
  const now = Date.now();
  const current = sessions.filter(
    (session) => session.status === 'LIVE' || new Date(session.scheduledAt).getTime() >= now,
  );
  const past = sessions.filter(
    (session) => session.status !== 'LIVE' && new Date(session.scheduledAt).getTime() < now,
  );

  const renderCard = (session: LiveSession) => (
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
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />}
      keyboardShouldPersistTaps="handled"
    >
      <View style={localStyles.intro}>
        <View style={localStyles.introIcon}>
          <Icon name="live" size={24} color={colors.primary} />
        </View>
        <View style={localStyles.introCopy}>
          <Text style={styles.sectionTitle} accessibilityRole="header">
            اللقاءات المباشرة
          </Text>
          <Text style={styles.tiny}>اللقاءات المتاحة لك حسب مدرستك وتراخيصها.</Text>
        </View>
      </View>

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

      {current.length > 0 ? (
        <View style={localStyles.section}>
          <Text style={localStyles.sectionTitle} accessibilityRole="header">
            القادمة والمباشرة ({current.length})
          </Text>
          {current.map(renderCard)}
        </View>
      ) : null}

      {past.length > 0 || initial ? (
        <CollapsibleSection
          key={current.length === 0 ? 'past-open' : 'past-closed'}
          title="اللقاءات السابقة"
          count={past.length}
          defaultExpanded={current.length === 0}
        >
          {past.length === 0 ? (
            <EmptyState icon="clock" title="لا توجد لقاءات سابقة" reason="ستظهر اللقاءات المنتهية هنا بعد انعقادها." />
          ) : (
            past.map(renderCard)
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

const localStyles = StyleSheet.create({
  intro: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  introIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  introCopy: { flex: 1, gap: space.xs },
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
