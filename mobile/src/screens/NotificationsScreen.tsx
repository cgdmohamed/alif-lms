import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  deleteNotification,
  formatDate,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/client';
import type { NotificationDto } from '../api/types';
import { colors, styles } from '../theme';

const PAGE_SIZE = 20;

const localStyles = StyleSheet.create({
  unreadItem: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  actionButton: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  actionText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  dangerText: { color: colors.danger, fontSize: 12, fontWeight: '600' },
  filters: { flexDirection: 'row', gap: 8 },
  filterButton: { borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingVertical: 8, paddingHorizontal: 14 },
  filterText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  loadingBox: { alignItems: 'center', gap: 8, paddingVertical: 16 },
});

/** Inbox: cursor pagination, unread styling and per-item actions. */
export function NotificationsScreen({
  refreshKey,
  unreadCount,
  onUnreadChange,
  onOpen,
}: {
  refreshKey: number;
  unreadCount: number;
  onUnreadChange: (count: number) => void;
  onOpen: (notification: NotificationDto) => void;
}) {
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    async (reset = false) => {
      if (!reset && (!hasMore || !cursor)) return;
      if (reset) setLoading(true);
      else setLoadingMore(true);
      try {
        const result = await listNotifications({
          ...(reset ? {} : { cursor }),
          limit: PAGE_SIZE,
          unreadOnly,
        });
        setItems((current) => (reset ? result.items : [...current, ...result.items]));
        setCursor(result.nextCursor);
        setHasMore(Boolean(result.nextCursor));
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر تحميل الإشعارات');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [cursor, hasMore, unreadOnly],
  );

  useEffect(() => {
    void load(true);
    // refreshKey is bumped by pushes/realtime events; toggling the filter also reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey, unreadOnly]);

  const fail = (err: unknown, fallback: string) => {
    setError(err instanceof Error ? err.message : fallback);
  };

  const markRead = async (item: NotificationDto) => {
    if (item.readAt || busyId) return;
    setBusyId(item.id);
    try {
      const updated = await markNotificationRead(item.id);
      setItems((current) => current.map((entry) => (entry.id === updated.id ? updated : entry)));
      onUnreadChange(Math.max(0, unreadCount - 1));
    } catch (err) {
      fail(err, 'تعذر تحديد الإشعار كمقروء');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (item: NotificationDto) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const result = await deleteNotification(item.id);
      if (result.deleted) {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
        if (!item.readAt) onUnreadChange(Math.max(0, unreadCount - 1));
      }
    } catch (err) {
      fail(err, 'تعذر حذف الإشعار');
    } finally {
      setBusyId(null);
    }
  };

  const markAll = async () => {
    if (busyId) return;
    setBusyId('all');
    try {
      await markAllNotificationsRead();
      onUnreadChange(0);
      await load(true);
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

  const showMarkAll = unreadCount > 0 || items.some((item) => !item.readAt);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={() => void load(true)} />
      }
    >
      <Text style={styles.title}>الإشعارات</Text>
      <Text style={styles.muted}>
        {unreadCount > 0 ? `لديك ${unreadCount} إشعار غير مقروء` : 'كل إشعاراتك مقروءة'}
      </Text>

      <View style={localStyles.filters}>
        <TouchableOpacity
          accessibilityRole="button"
          style={[localStyles.filterButton, !unreadOnly && styles.optionSelected]}
          disabled={busyId === 'all'}
          onPress={() => setUnreadOnly(false)}
        >
          <Text style={[localStyles.filterText, !unreadOnly && { color: colors.primary }]}>الكل</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          style={[localStyles.filterButton, unreadOnly && styles.optionSelected]}
          disabled={busyId === 'all'}
          onPress={() => setUnreadOnly(true)}
        >
          <Text style={[localStyles.filterText, unreadOnly && { color: colors.primary }]}>
            غير المقروءة
          </Text>
        </TouchableOpacity>
      </View>

      {showMarkAll ? (
        <TouchableOpacity
          style={[styles.button, styles.buttonSecondary]}
          disabled={busyId === 'all'}
          onPress={() => void markAll()}
        >
          <Text style={styles.buttonSecondaryText}>
            {busyId === 'all' ? 'جارٍ التحديث...' : 'تحديد الكل كمقروء'}
          </Text>
        </TouchableOpacity>
      ) : null}

      {error ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{error}</Text>
          <TouchableOpacity onPress={() => void load(true)}>
            <Text style={styles.bannerErrorText}>إعادة المحاولة</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {loading ? (
        <View style={[styles.card, localStyles.loadingBox]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.muted}>جارٍ تحميل الإشعارات...</Text>
        </View>
      ) : null}

      {!loading && items.length === 0 && !error ? (
        <View style={styles.card}>
          <Text style={styles.text}>
            {unreadOnly ? 'لا توجد إشعارات غير مقروءة.' : 'لا توجد إشعارات حالياً.'}
          </Text>
        </View>
      ) : null}

      {items.map((item) => {
        const unread = !item.readAt;
        return (
          <TouchableOpacity
            key={item.id}
            accessibilityRole="button"
            style={[styles.listItem, unread && localStyles.unreadItem]}
            onPress={() => open(item)}
          >
            <View style={styles.row}>
              <Text style={[styles.sectionTitle, { flex: 1 }]}>{item.title}</Text>
              {unread ? <View style={localStyles.unreadDot} /> : null}
            </View>
            <Text style={styles.text}>{item.body}</Text>
            <View style={styles.row}>
              <Text style={styles.tiny}>{formatDate(item.createdAt)}</Text>
              {unread ? (
                <View style={styles.badge}>
                  <Text style={{ color: colors.primary, fontSize: 12 }}>جديدة</Text>
                </View>
              ) : null}
            </View>
            <View style={localStyles.actions}>
              {unread ? (
                <TouchableOpacity
                  style={localStyles.actionButton}
                  disabled={busyId === item.id}
                  onPress={() => void markRead(item)}
                >
                  <Text style={localStyles.actionText}>تحديد كمقروء</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={localStyles.actionButton}
                disabled={busyId === item.id}
                onPress={() => void remove(item)}
              >
                <Text style={localStyles.dangerText}>حذف</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        );
      })}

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
