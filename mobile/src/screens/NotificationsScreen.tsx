import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';
import {
  deleteNotification,
  formatDate,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/client';
import type { NotificationDto } from '../api/types';
import type { PushAccess } from '../notifications/useExpoPush';
import {
  AppButton,
  Badge,
  Banner,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { DetailSkeleton } from '../components/ui/Skeleton';
import { colors, fontSize, minTouch, radius, space, styles } from '../theme';

const PAGE_SIZE = 20;
const UNDO_SECONDS = 5;

type PendingDelete = {
  id: string;
  item: NotificationDto;
  index: number;
  timer: ReturnType<typeof setTimeout>;
};

const localStyles = StyleSheet.create({
  unreadItem: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  openArea: { gap: space.sm - 2, minHeight: minTouch },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  filterRow: { flexDirection: 'row', gap: space.sm },
  pill: {
    position: 'absolute',
    top: space.sm,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: minTouch,
    paddingHorizontal: space.md + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 3,
  },
  pillText: { color: '#fff', fontSize: fontSize.tiny, fontWeight: 'bold' },
  snackbar: {
    position: 'absolute',
    bottom: space.md,
    left: space.md,
    right: space.md,
    minHeight: minTouch,
    backgroundColor: colors.text,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  snackbarText: { color: '#fff', fontSize: fontSize.tiny + 1, flex: 1, textAlign: 'right' },
  snackbarAction: { color: '#a7f3d0', fontSize: fontSize.tiny, fontWeight: 'bold' },
});

/** Inbox: cursor pagination, unread styling and per-item actions. */
export function NotificationsScreen({
  refreshKey,
  unreadCount,
  pushAccess,
  onUnreadChange,
  onOpen,
}: {
  refreshKey: number;
  unreadCount: number;
  pushAccess: PushAccess;
  onUnreadChange: (count: number) => void;
  onOpen: (notification: NotificationDto) => void;
}) {
  const [items, setItems] = useState<NotificationDto[]>([]);
  const itemsRef = useRef<NotificationDto[]>([]);
  itemsRef.current = items;
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [newCount, setNewCount] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState<NotificationDto | null>(null);
  const [snackbar, setSnackbar] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollOffset = useRef(0);
  const pendingDeletes = useRef<Map<string, PendingDelete>>(new Map());

  const load = useCallback(
    async (mode: 'initial' | 'more' | 'refresh' | 'realtime') => {
      if (mode === 'more' && (!hasMore || !cursor)) return;
      if (mode === 'initial') setLoading(true);
      if (mode === 'refresh') setRefreshing(true);
      if (mode === 'more') setLoadingMore(true);
      try {
        const result = await listNotifications({
          ...(mode === 'more' ? { cursor } : {}),
          limit: PAGE_SIZE,
          unreadOnly,
        });
        if (mode === 'more') {
          setItems((current) => [...current, ...result.items]);
        } else if (mode === 'initial') {
          setItems(result.items);
          setCursor(result.nextCursor);
          setHasMore(Boolean(result.nextCursor));
          setNewCount(0);
        } else {
          // Pull-to-refresh and realtime events prepend only genuinely new
          // items. The existing cursor and the user's scroll position survive.
          const known = new Set(itemsRef.current.map((item) => item.id));
          const fresh = result.items.filter((item) => !known.has(item.id));
          if (fresh.length) {
            setItems((current) => [...fresh, ...current]);
            if (scrollOffset.current < 48) scrollRef.current?.scrollTo({ y: 0, animated: true });
            else setNewCount((count) => count + fresh.length);
          }
        }
        setError(null);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [cursor, hasMore, unreadOnly],
  );

  useEffect(() => {
    void load('initial');
    // refreshKey is bumped by pushes/realtime events; toggling the filter reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, unreadOnly]);

  const commitDelete = useCallback((id: string) => {
    const pending = pendingDeletes.current.get(id);
    if (!pending) return;
    pendingDeletes.current.delete(id);
    void deleteNotification(id)
      .then(() => {
        if (!pending.item.readAt) onUnreadChange(Math.max(0, unreadCount - 1));
      })
      .catch((err: unknown) => {
        setError(err);
        setItems((current) => {
          const next = [...current];
          next.splice(Math.min(pending.index, next.length), 0, pending.item);
          return next;
        });
      })
      .finally(() => setSnackbar((current) => (current === id ? null : current)));
  }, [onUnreadChange, unreadCount]);

  // Never lose a pending delete if the user leaves the inbox during the undo window.
  useEffect(() => {
    const pending = pendingDeletes.current;
    return () => {
      pending.forEach((entry) => {
        clearTimeout(entry.timer);
        void deleteNotification(entry.id).catch(() => undefined);
      });
      pending.clear();
    };
  }, []);

  const fail = (err: unknown, fallback: string) => {
    setError(err);
    setStatusMessage(fallback);
  };

  const markRead = async (item: NotificationDto) => {
    if (item.readAt || busyId) return;
    setBusyId(item.id);
    setStatusMessage('');
    try {
      const updated = await markNotificationRead(item.id);
      setItems((current) => current.map((entry) => (entry.id === updated.id ? updated : entry)));
      onUnreadChange(Math.max(0, unreadCount - 1));
      setStatusMessage('تم تحديد الإشعار كمقروء');
    } catch (err) {
      fail(err, 'تعذر تحديد الإشعار كمقروء');
    } finally {
      setBusyId(null);
    }
  };

  const requestDelete = (item: NotificationDto) => {
    if (busyId) return;
    setStatusMessage('');
    setConfirmDelete(item);
  };

  const confirmRemove = () => {
    const item = confirmDelete;
    if (!item) return;
    const index = itemsRef.current.findIndex((entry) => entry.id === item.id);
    setConfirmDelete(null);
    setItems((current) => current.filter((entry) => entry.id !== item.id));
    setSnackbar(item.id);
    const timer = setTimeout(() => commitDelete(item.id), UNDO_SECONDS * 1000);
    pendingDeletes.current.set(item.id, { id: item.id, item, index: Math.max(0, index), timer });
  };

  const undoRemove = () => {
    if (!snackbar) return;
    const pending = pendingDeletes.current.get(snackbar);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDeletes.current.delete(pending.id);
    setItems((current) => {
      const next = [...current];
      next.splice(Math.min(pending.index, next.length), 0, pending.item);
      return next;
    });
    setSnackbar(null);
    setStatusMessage('تم التراجع عن الحذف');
  };

  const markAll = async () => {
    if (busyId) return;
    setBusyId('all');
    setStatusMessage('');
    try {
      await markAllNotificationsRead();
      onUnreadChange(0);
      setStatusMessage('تم تحديد كل الإشعارات كمقروءة');
      await load('refresh');
    } catch (err) {
      fail(err, 'تعذر تحديد كل الإشعارات كمقروءة');
    } finally {
      setBusyId(null);
    }
  };

  const open = (item: NotificationDto) => {
    if (!item.readAt) void markRead(item);
    onOpen(item);
  };

  const pushRecovery = pushAccess.permissionDenied
    ? {
        message: 'إشعارات الدفع متوقفة على هذا الجهاز. لن تصلك تنبيهات اللقاءات والتكليفات.',
        actionLabel: pushAccess.canRequest ? 'تفعيل الإشعارات' : 'فتح إعدادات الإشعارات',
        onAction: () => void (pushAccess.canRequest ? pushAccess.request() : pushAccess.openSettings()),
      }
    : null;

  const showMarkAll = unreadCount > 0 || items.some((item) => !item.readAt);
  const initial = loading && items.length === 0;

  return (
    <View style={styles.screen}>
      {newCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${newCount} إشعارات جديدة، اضغط للانتقال إليها`}
          onPress={() => {
            scrollRef.current?.scrollTo({ y: 0, animated: true });
            setNewCount(0);
          }}
          style={localStyles.pill}
        >
          <Icon name="notifications" size={16} color="#ffffff" />
          <Text style={localStyles.pillText}>إشعارات جديدة ({newCount})</Text>
        </Pressable>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={styles.container}
        onScroll={(event) => {
          scrollOffset.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={100}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.muted}>
          {unreadCount > 0 ? `لديك ${unreadCount} إشعار غير مقروء` : 'كل إشعاراتك مقروءة'}
        </Text>

        <View style={localStyles.filterRow}>
          <AppButton
            label="الكل"
            variant={!unreadOnly ? 'primary' : 'secondary'}
            onPress={() => setUnreadOnly(false)}
            disabled={busyId === 'all'}
          />
          <AppButton
            label="غير المقروءة"
            variant={unreadOnly ? 'primary' : 'secondary'}
            onPress={() => setUnreadOnly(true)}
            disabled={busyId === 'all'}
          />
        </View>

        {showMarkAll ? (
          <AppButton
            label={busyId === 'all' ? 'جارٍ التحديث...' : 'تحديد الكل كمقروء'}
            variant="secondary"
            icon="check"
            busy={busyId === 'all'}
            onPress={() => void markAll()}
          />
        ) : null}

        {pushRecovery ? (
          <Banner tone="warning" message={pushRecovery.message} actionLabel={pushRecovery.actionLabel} onAction={pushRecovery.onAction} />
        ) : null}

        {statusMessage ? (
          <View accessible accessibilityLiveRegion="polite">
            <Banner tone="success" message={statusMessage} />
          </View>
        ) : null}

        <ErrorBanner error={error} fallback="تعذر تحميل الإشعارات" onRetry={() => void load('initial')} />

        {initial ? <DetailSkeleton rows={4} /> : null}

        {!initial && items.length === 0 && !error ? (
          <EmptyState
            icon="notifications"
            title={unreadOnly ? 'لا توجد إشعارات غير مقروءة' : 'صندوق الإشعارات فارغ'}
            reason={
              unreadOnly
                ? 'كل إشعاراتك مقروءة. يمكنك عرض كل الإشعارات من التصفية أعلاه.'
                : 'ستظهر هنا التنبيهات المرتبطة بدوراتك ولقاءاتك وتكليفاتك.'
            }
            actionLabel={unreadOnly ? 'عرض كل الإشعارات' : 'تحديث الإشعارات'}
            onAction={() => (unreadOnly ? setUnreadOnly(false) : void load('refresh'))}
          />
        ) : null}

        {items.map((item) => {
          const unread = !item.readAt;
          return (
            <View key={item.id} style={[styles.listItem, unread && localStyles.unreadItem]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`فتح الإشعار: ${item.title}`}
                accessibilityHint={item.body}
                onPress={() => open(item)}
                style={localStyles.openArea}
                hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
              >
                <View style={styles.row}>
                  <Text style={[styles.sectionTitle, { flex: 1 }]}>{item.title}</Text>
                  {unread ? <View style={localStyles.unreadDot} /> : null}
                </View>
                <Text style={styles.text}>{item.body}</Text>
                <View style={styles.row}>
                  <Text style={styles.tiny}>{formatDate(item.createdAt)}</Text>
                  {unread ? <Badge label="جديدة" tone="primary" /> : null}
                </View>
              </Pressable>
              <View style={localStyles.actions}>
                {unread ? (
                  <AppButton
                    label="تحديد كمقروء"
                    variant="secondary"
                    busy={busyId === item.id}
                    onPress={() => void markRead(item)}
                  />
                ) : null}
                <AppButton
                  label="حذف"
                  variant="danger"
                  icon="trash"
                  disabled={busyId !== null}
                  onPress={() => requestDelete(item)}
                />
              </View>
            </View>
          );
        })}

        {hasMore ? (
          <AppButton
            label={loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
            variant="secondary"
            busy={loadingMore}
            onPress={() => void load('more')}
          />
        ) : null}
      </ScrollView>

      {snackbar ? (
        <View style={localStyles.snackbar} accessible accessibilityLiveRegion="polite">
          <Text style={localStyles.snackbarText}>تم حذف الإشعار</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تراجع عن حذف الإشعار"
            onPress={undoRemove}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text style={localStyles.snackbarAction}>تراجع</Text>
          </Pressable>
        </View>
      ) : null}

      <ConfirmDialog
        visible={Boolean(confirmDelete)}
        title="حذف الإشعار؟"
        message="سيُحذف الإشعار من صندوق الوارد ولا يمكن استرجاعه بعد تأكيد الحذف."
        consequence={confirmDelete?.title ?? ''}
        confirmLabel="حذف الإشعار"
        busy={busyId !== null}
        onConfirm={confirmRemove}
        onCancel={() => setConfirmDelete(null)}
      />
    </View>
  );
}
