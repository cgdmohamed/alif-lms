import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { Text } from '../components/ui/Typography';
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
  IconButton,
  Banner,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { DetailSkeleton } from '../components/ui/Skeleton';
import {
  colors,
  elevation,
  font,
  fontSize,
  lineHeight,
  minTouch,
  radius,
  space,
  styles,
} from '../theme';

const PAGE_SIZE = 20;
const UNDO_SECONDS = 5;

type PendingDelete = {
  id: string;
  item: NotificationDto;
  index: number;
  timer: ReturnType<typeof setTimeout>;
};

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
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.neutral,
    padding: space.md,
  },
  summaryCopy: { flex: 1, gap: space.xs },
  summaryLabel: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    fontWeight: '500',
    color: colors.muted,
    textAlign: 'right',
  },
  summaryValue: {
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  summaryButton: { paddingHorizontal: space.md },
  summaryButtonText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
  },
  newPill: {
    position: 'absolute',
    top: space.md,
    alignSelf: 'center',
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: minTouch,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    ...elevation.floating,
  },
  newPillText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
    color: '#ffffff',
  },
  itemCard: {
    borderBottomWidth: 1,
    borderColor: colors.neutral,
    paddingVertical: space.md,
    paddingHorizontal: space.sm,
    gap: space.xs,
  },
  unreadCard: { backgroundColor: colors.soft, borderRadius: radius.sm },
  itemPress: { minHeight: minTouch, flex: 1 },
  itemHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  itemIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCopy: { flex: 1, gap: space.xs },
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  itemTitle: {
    flex: 1,
    fontFamily: font.bold,
    fontSize: fontSize.card,
    lineHeight: lineHeight.card,
    fontWeight: '700',
    color: colors.deep,
    textAlign: 'right',
  },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  itemBody: {
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: colors.text,
    textAlign: 'right',
  },
  itemMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  itemTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  dateHeading: { color: colors.muted, fontFamily: font.medium, fontSize: fontSize.label, marginTop: space.sm },
  itemActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  itemActionButton: { flexGrow: 1, flexBasis: 120, paddingHorizontal: space.sm },
  itemActionText: {
    fontFamily: font.medium,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '500',
  },
  snackbar: {
    position: 'absolute',
    bottom: space.md,
    left: space.md,
    right: space.md,
    minHeight: minTouch,
    backgroundColor: colors.deep,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    ...elevation.floating,
  },
  snackbarText: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    color: '#ffffff',
    textAlign: 'right',
  },
  snackbarAction: {
    fontFamily: font.bold,
    fontSize: fontSize.label,
    lineHeight: lineHeight.label,
    fontWeight: '700',
    color: '#ffffff',
  },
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
  const [expandedActions, setExpandedActions] = useState<string | null>(null);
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
          style={localStyles.newPill}
        >
          <Icon name="notifications" size={18} color="#ffffff" />
          <Text style={localStyles.newPillText}>إشعارات جديدة ({newCount})</Text>
        </Pressable>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={[styles.container, { gap: space.md }]}
        onScroll={(event) => {
          scrollOffset.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={100}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />}
        keyboardShouldPersistTaps="handled"
      >
        <View style={localStyles.summaryCard}>
          <View style={localStyles.summaryCopy}>
            <Text style={localStyles.summaryValue}>
              {unreadCount > 0 ? `${unreadCount} إشعار غير مقروء` : 'كل إشعاراتك مقروءة'}
            </Text>
          </View>
          {showMarkAll ? (
            <AppButton
              label={busyId === 'all' ? 'جارٍ التحديث...' : 'تحديد الكل كمقروء'}
              variant="quiet"
              icon="check"
              busy={busyId === 'all'}
              onPress={() => void markAll()}
              style={localStyles.summaryButton}
              textStyle={localStyles.summaryButtonText}
            />
          ) : null}
        </View>

        <SegmentedControl
          accessibilityLabel="تصفية الإشعارات"
          value={unreadOnly ? 'unread' : 'all'}
          onChange={(value) => setUnreadOnly(value === 'unread')}
          options={[
            { value: 'all', label: 'الكل' },
            { value: 'unread', label: 'غير المقروءة' },
          ]}
          disabled={busyId === 'all'}
        />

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

        {items.map((item, index) => {
          const day = new Date(item.createdAt).toDateString();
          const showDay = index === 0 || new Date(items[index - 1].createdAt).toDateString() !== day;
          const unread = !item.readAt;
          return (
            <View key={item.id}>
              {showDay ? <Text style={localStyles.dateHeading}>{new Date(item.createdAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' })}</Text> : null}
              <View style={[localStyles.itemCard, unread && localStyles.unreadCard]}>
              <View style={localStyles.itemTop}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`فتح الإشعار: ${item.title}`}
                accessibilityHint={item.body}
                onPress={() => open(item)}
                style={localStyles.itemPress}
                hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
              >
                <View style={localStyles.itemHead}>
                  <View style={localStyles.itemIcon}>
                    <Icon name="notifications" size={20} color={colors.primary} />
                  </View>
                  <View style={localStyles.itemCopy}>
                    <View style={localStyles.itemTitleRow}>
                      <Text style={localStyles.itemTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      {unread ? <View style={localStyles.unreadDot} /> : null}
                    </View>
                    <Text style={localStyles.itemBody}>{item.body}</Text>
                    <View style={localStyles.itemMeta}>
                      <Text style={styles.tiny}>{formatDate(item.createdAt)}</Text>
                    </View>
                  </View>
                </View>
              </Pressable>
              <IconButton icon="chevronDown" label={expandedActions === item.id ? "إخفاء إجراءات الإشعار" : "إجراءات الإشعار"} onPress={() => setExpandedActions(current => current === item.id ? null : item.id)} tone="muted" style={{ borderWidth: 0 }} />
              </View>
              {expandedActions === item.id ? <View style={localStyles.itemActions}>
                {unread ? (
                  <AppButton
                    label="تحديد كمقروء"
                    variant="secondary"
                    busy={busyId === item.id}
                    onPress={() => void markRead(item)}
                    style={localStyles.itemActionButton}
                    textStyle={localStyles.itemActionText}
                  />
                ) : null}
                <AppButton
                  label="حذف"
                  variant="danger"
                  icon="trash"
                  disabled={busyId !== null}
                  onPress={() => requestDelete(item)}
                  style={localStyles.itemActionButton}
                  textStyle={localStyles.itemActionText}
                />
              </View> : null}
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
