import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useCrossfade, useReducedMotion } from '../components/ui/motion';
import { BottomSheet } from '../components/ui/BottomSheet';
import { Text } from '../components/ui/Typography';
import {
  deleteNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/client';
import type { NotificationDto } from '../api/types';
import type { PushAccess } from '../notifications/useExpoPush';
import {
  AppButton,
  Banner,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  FilterChips,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { DetailSkeleton } from '../components/ui/Skeleton';
import {
  NOTIFICATION_FILTERS,
  NotificationCard,
  NotificationHeader,
  filterNotifications,
  sortNotifications,
  type NotificationFilter,
} from '../components/notification';
import { colors, elevation, font, fontSize, lineHeight, minTouch, radius, space, styles } from '../theme';
import { centeredContent, useResponsive } from '../hooks/useResponsive';
import { rtlViewProps } from '../webRtl';

const PAGE_SIZE = 20;
const UNDO_SECONDS = 5;

type PendingDelete = {
  id: string;
  item: NotificationDto;
  index: number;
  timer: ReturnType<typeof setTimeout>;
};

const localStyles = StyleSheet.create({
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
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: -space.sm },
  list: { gap: space.md },
  unreadToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: minTouch,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexShrink: 0,
  },
  unreadToggleActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  unreadToggleText: {
    fontFamily: font.medium,
    fontSize: fontSize.tiny,
    lineHeight: lineHeight.tiny,
    fontWeight: '500',
    color: colors.muted,
    textAlign: 'center',
  },
  unreadToggleTextActive: { color: colors.primary },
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

/** Inbox: client-side filters, newest-first cards and existing read/delete behavior. */
export function NotificationsScreen({
  refreshKey,
  unreadCount,
  pushAccess,
  onUnreadChange,
  onUnreadRefresh,
  onOpen,
  onNavigateProfile,
}: {
  refreshKey: number;
  unreadCount: number;
  pushAccess: PushAccess;
  onUnreadChange: (count: number) => void;
  onUnreadRefresh: () => void;
  onOpen: (notification: NotificationDto) => void;
  onNavigateProfile: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const r = useResponsive();
  const [expandedActions, setExpandedActions] = useState<string | null>(null);
  const [items, setItems] = useState<NotificationDto[]>([]);
  const actionItem = items.find((item) => item.id === expandedActions);
  const itemsRef = useRef<NotificationDto[]>([]);
  itemsRef.current = items;
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [typeFilter, setTypeFilter] = useState<NotificationFilter>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const crossfade = useCrossfade(`${typeFilter}:${unreadOnly ? 'unread' : 'all'}`);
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
        });
        if (mode === 'more') {
          setItems((current) => sortNotifications([...current, ...result.items]));
          setCursor(result.nextCursor);
          setHasMore(Boolean(result.nextCursor));
        } else if (mode === 'initial') {
          setItems(sortNotifications(result.items));
          setCursor(result.nextCursor);
          setHasMore(Boolean(result.nextCursor));
          setNewCount(0);
        } else {
          // Pull-to-refresh and realtime events keep the cursor and scroll
          // position, while merging read-state changes for already loaded items.
          const known = new Set(itemsRef.current.map((item) => item.id));
          const fresh = result.items.filter((item) => !known.has(item.id));
          setItems((current) =>
            sortNotifications([
              ...fresh,
              ...current.map((item) => result.items.find((entry) => entry.id === item.id) ?? item),
            ]),
          );
          if (fresh.length) {
            if (scrollOffset.current < 48) scrollRef.current?.scrollTo({ y: 0, animated: !reducedMotion });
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
    [cursor, hasMore, reducedMotion],
  );

  const didMount = useRef(false);
  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      void load('initial');
      return;
    }
    // Push/realtime events must preserve cursor, read-state merges and scroll position.
    void load('refresh');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const commitDelete = useCallback((id: string) => {
    const pending = pendingDeletes.current.get(id);
    if (!pending) return;
    pendingDeletes.current.delete(id);
    void deleteNotification(id)
      .then(() => {
        if (!pending.item.readAt) onUnreadChange(Math.max(0, unreadCount - 1));
        onUnreadRefresh();
      })
      .catch((err: unknown) => {
        setError(err);
        setItems((current) => {
          const next = sortNotifications([...current, pending.item]);
          return next;
        });
      })
      .finally(() => setSnackbar((current) => (current === id ? null : current)));
  }, [onUnreadChange, onUnreadRefresh, unreadCount]);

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
      onUnreadRefresh();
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
      return sortNotifications(next);
    });
    setSnackbar(null);
    setStatusMessage('تم التراجع عن الحذف');
  };

  const markAll = async () => {
    if (busyId || unreadCount === 0) return;
    setBusyId('all');
    setStatusMessage('');
    try {
      await markAllNotificationsRead();
      onUnreadChange(0);
      onUnreadRefresh();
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

  const pushRecovery =
    pushAccess.status === 'denied'
      ? {
          message: 'إشعارات الدفع متوقفة على هذا الجهاز. لن تصلك تنبيهات اللقاءات والتكليفات.',
          actionLabel: pushAccess.canRequest ? 'تفعيل الإشعارات' : 'فتح إعدادات الإشعارات',
          onAction: () => void (pushAccess.canRequest ? pushAccess.request() : pushAccess.openSettings()),
        }
      : pushAccess.status === 'unconfigured'
        ? {
            // Deliberately informational: nothing the student can fix here. The
            // build needs an Expo projectId and Firebase/FCM credentials to
            // carry pushes; in-app notifications keep arriving meanwhile.
            message:
              'تعذّر تفعيل إشعارات الدفع على هذا الجهاز (قد يحتاج البناء إعداد Expo Push وFirebase). ستصلك التنبيهات داخل التطبيق فقط.',
            actionLabel: undefined,
            onAction: undefined,
          }
        : null;

  const initial = loading && items.length === 0;
  const visibleItems = filterNotifications(items, typeFilter, unreadOnly);
  const hasFilters = typeFilter !== 'all' || unreadOnly;
  const filteredEmptyAction = hasMore
    ? { label: 'تحميل المزيد', onAction: () => void load('more') }
    : hasFilters
      ? {
          label: 'عرض كل الإشعارات',
          onAction: () => {
            setTypeFilter('all');
            setUnreadOnly(false);
          },
        }
      : null;

  return (
    <View style={styles.screen}>
      {newCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${newCount} إشعارات جديدة، اضغط للانتقال إليها`}
          onPress={() => {
            scrollRef.current?.scrollTo({ y: 0, animated: !reducedMotion });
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
        contentContainerStyle={[styles.container, { gap: space.md }, r.content, !r.compact && centeredContent(760)]}
        onScroll={(event) => {
          scrollOffset.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={100}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} />}
        keyboardShouldPersistTaps="handled"
      >
        <NotificationHeader
          unreadCount={unreadCount}
          busy={busyId === 'all'}
          onMarkAll={() => void markAll()}
          onNavigateProfile={onNavigateProfile}
        />

        <View {...rtlViewProps} style={localStyles.filterRow}>
          <View style={{ flex: 1 }}>
            <FilterChips
              accessibilityLabel="تصفية الإشعارات"
              value={typeFilter}
              onChange={setTypeFilter}
              options={NOTIFICATION_FILTERS}
              disabled={busyId === 'all'}
            />
          </View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="غير المقروءة فقط"
            accessibilityState={{ checked: unreadOnly, disabled: busyId === 'all' }}
            disabled={busyId === 'all'}
            onPress={() => setUnreadOnly((value) => !value)}
            style={({ pressed }) => [
              localStyles.unreadToggle,
              unreadOnly && localStyles.unreadToggleActive,
              pressed && busyId !== 'all' && { opacity: 0.8 },
            ]}
          >
            <Icon name={unreadOnly ? 'check' : 'circle'} size={16} color={unreadOnly ? colors.primary : colors.muted} />
            <Text style={[localStyles.unreadToggleText, unreadOnly && localStyles.unreadToggleTextActive]}>
              غير المقروءة
            </Text>
          </Pressable>
        </View>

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
            title="صندوق الإشعارات فارغ"
            reason="ستظهر هنا التنبيهات المرتبطة بدوراتك ولقاءاتك وتكليفاتك."
            actionLabel="تحديث الإشعارات"
            onAction={() => void load('refresh')}
          />
        ) : null}

        {!initial && items.length > 0 && visibleItems.length === 0 && !error ? (
          <EmptyState
            icon="notifications"
            title="لا توجد إشعارات مطابقة"
            reason={hasMore ? 'جرّب تحميل المزيد من الإشعارات أو تغيير التصفية.' : 'جرّب تغيير التصفية لعرض إشعارات أخرى.'}
            actionLabel={filteredEmptyAction?.label}
            onAction={filteredEmptyAction?.onAction}
          />
        ) : null}

        <Animated.View style={[localStyles.list, { opacity: crossfade.opacity }]}>
          {visibleItems.map((item) => (
            <NotificationCard
              key={item.id}
              notification={item}
              onOpen={open}
              onManage={(notification) => setExpandedActions(notification.id)}
              busy={busyId === item.id || busyId === 'all'}
            />
          ))}
        </Animated.View>

        {hasMore && visibleItems.length > 0 ? (
          <AppButton
            label={loadingMore ? 'جارٍ التحميل...' : 'تحميل المزيد'}
            variant="secondary"
            busy={loadingMore}
            onPress={() => void load('more')}
          />
        ) : null}
      </ScrollView>

      <BottomSheet
        visible={Boolean(actionItem)}
        title={actionItem?.title ?? 'إجراءات الإشعار'}
        close={() => setExpandedActions(null)}
        centerTitle
        ghostClose
      >
        {actionItem && !actionItem.readAt ? (
          <AppButton
            label="تحديد كمقروء"
            variant="secondary"
            icon="check"
            busy={busyId === actionItem.id}
            onPress={() => {
              setExpandedActions(null);
              void markRead(actionItem);
            }}
          />
        ) : null}
        {actionItem ? (
          <AppButton
            label="حذف الإشعار"
            variant="danger"
            icon="trash"
            disabled={busyId !== null}
            onPress={() => {
              setExpandedActions(null);
              requestDelete(actionItem);
            }}
          />
        ) : null}
      </BottomSheet>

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
