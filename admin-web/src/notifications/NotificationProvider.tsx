import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { notificationsApi, wsUrl } from '../api/client';
import type { NotificationDto } from '../api/types';
import { useAuth } from '../auth/AuthProvider';

export type PushStatus = 'idle' | 'checking' | 'enabled' | 'denied' | 'unsupported' | 'error';

type NotificationValue = {
  items: NotificationDto[];
  unreadCount: number;
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  wsConnected: boolean;
  pushStatus: PushStatus;
  pushMessage: string | null;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  enablePush: () => Promise<void>;
  disablePush: () => Promise<void>;
};

const NotificationContext = createContext<NotificationValue | null>(null);
const PAGE_SIZE = 20;
const MAX_ITEMS = 100;
const POLL_MS = 30_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNotificationDto(value: unknown): value is NotificationDto {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.body === 'string' &&
    typeof value.createdAt === 'string' &&
    (value.readAt === null || typeof value.readAt === 'string')
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'حدث خطأ غير متوقع';
}

function mergeItems(...groups: NotificationDto[][]): NotificationDto[] {
  const byId = new Map<string, NotificationDto>();
  for (const item of groups.flat()) byId.set(item.id, item);
  return [...byId.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_ITEMS);
}

/** VAPID keys are URL-safe base64; no extra dependency is needed for the conversion. */
function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const token = session?.accessToken ?? '';
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [pushStatus, setPushStatus] = useState<PushStatus>('idle');
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const itemsRef = useRef(items);
  const lastSyncRef = useRef('');
  const loadingMoreRef = useRef(false);
  itemsRef.current = items;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [list, count] = await Promise.all([
        notificationsApi.list({ limit: PAGE_SIZE }),
        notificationsApi.unreadCount(),
      ]);
      setItems(list.items);
      setNextCursor(list.nextCursor);
      setUnreadCount(count.count);
      setError(null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  }, []);

  /** Catch-up fetch used on socket connect and while the socket is down. */
  const syncSince = useCallback(async () => {
    try {
      const after = lastSyncRef.current || new Date(Date.now() - 5_000).toISOString();
      const { items: fresh } = await notificationsApi.since(after);
      lastSyncRef.current = new Date().toISOString();
      if (fresh.length > 0) setItems((previous) => mergeItems(previous, fresh));
      const { count } = await notificationsApi.unreadCount();
      setUnreadCount(count);
    } catch {
      // Keep the old cursor so the next poll retries the same window.
    }
  }, []);

  useEffect(() => {
    lastSyncRef.current = new Date(Date.now() - 5_000).toISOString();
    if (!token) {
      setItems([]);
      setUnreadCount(0);
      setNextCursor(null);
      setError(null);
      setWsConnected(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let pollTimer: number | undefined;
    let attempt = 0;

    const stopPolling = () => {
      if (pollTimer !== undefined) {
        window.clearInterval(pollTimer);
        pollTimer = undefined;
      }
    };
    const startPolling = () => {
      if (disposed || pollTimer !== undefined) return;
      void syncSince();
      pollTimer = window.setInterval(() => void syncSince(), POLL_MS);
    };
    const scheduleReconnect = () => {
      if (disposed || reconnectTimer !== undefined) return;
      const delay = Math.min(30_000, 1_000 * 2 ** attempt);
      attempt += 1;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = undefined;
        connect();
      }, delay);
    };
    const connect = () => {
      if (disposed) return;
      try {
        socket = new WebSocket(wsUrl('/ws'));
      } catch {
        scheduleReconnect();
        return;
      }
      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setWsConnected(true);
        stopPolling();
        socket?.send(JSON.stringify({ type: 'auth', token }));
        void syncSince();
      };
      socket.onmessage = (event: MessageEvent<string>) => {
        if (disposed || typeof event.data !== 'string') return;
        let frame: unknown;
        try {
          frame = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!isRecord(frame) || typeof frame.type !== 'string') return;
        const payload = frame.data;
        switch (frame.type) {
          case 'notification:new': {
            if (!isNotificationDto(payload)) return;
            if (!itemsRef.current.some((item) => item.id === payload.id) && !payload.readAt) {
              setUnreadCount((current) => current + 1);
            }
            setItems((previous) => mergeItems(previous, [payload]));
            return;
          }
          case 'notification:read': {
            if (!isRecord(payload) || typeof payload.id !== 'string') return;
            const readAt =
              typeof payload.readAt === 'string' ? payload.readAt : new Date().toISOString();
            setItems((previous) =>
              previous.map((item) => (item.id === payload.id ? { ...item, readAt } : item)),
            );
            return;
          }
          case 'notification:unread-count': {
            if (isRecord(payload) && typeof payload.count === 'number' && Number.isFinite(payload.count)) {
              setUnreadCount(Math.max(0, payload.count));
            }
            return;
          }
          default:
            return;
        }
      };
      socket.onerror = () => {
        // The token is never logged; close() drives the reconnect path.
        socket?.close();
      };
      socket.onclose = () => {
        if (disposed) return;
        setWsConnected(false);
        socket = null;
        startPolling();
        scheduleReconnect();
      };
    };

    void refresh();
    startPolling();
    connect();
    return () => {
      disposed = true;
      stopPolling();
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [token, refresh, syncSince]);

  useEffect(() => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setPushStatus('unsupported');
      return;
    }
    if (Notification.permission === 'denied') {
      setPushStatus('denied');
      return;
    }
    let cancelled = false;
    void navigator.serviceWorker
      .getRegistration('/sw.js')
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setPushStatus(subscription ? 'enabled' : 'idle');
      })
      .catch(() => {
        if (!cancelled) setPushStatus('idle');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const list = await notificationsApi.list({ cursor: nextCursor, limit: PAGE_SIZE });
      setItems((previous) => mergeItems(previous, list.items));
      setNextCursor(list.nextCursor);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [nextCursor]);

  const markRead = useCallback(
    async (id: string) => {
      const previous = itemsRef.current.find((item) => item.id === id);
      const readAt = new Date().toISOString();
      setItems((current) =>
        current.map((item) => (item.id === id ? { ...item, readAt } : item)),
      );
      if (previous && !previous.readAt) setUnreadCount((current) => Math.max(0, current - 1));
      try {
        const updated = await notificationsApi.markRead(id);
        setItems((current) => current.map((item) => (item.id === id ? updated : item)));
      } catch (err) {
        setError(messageOf(err));
        void refresh();
      }
    },
    [refresh],
  );

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString();
    setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? now })));
    setUnreadCount(0);
    try {
      await notificationsApi.markAllRead();
    } catch (err) {
      setError(messageOf(err));
      void refresh();
    }
  }, [refresh]);

  const remove = useCallback(
    async (id: string) => {
      const previous = itemsRef.current.find((item) => item.id === id);
      setItems((current) => current.filter((item) => item.id !== id));
      if (previous && !previous.readAt) setUnreadCount((current) => Math.max(0, current - 1));
      try {
        await notificationsApi.remove(id);
      } catch (err) {
        setError(messageOf(err));
        void refresh();
      }
    },
    [refresh],
  );

  const enablePush = useCallback(async () => {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      setPushStatus('unsupported');
      setPushMessage('هذا المتصفح لا يدعم الإشعارات.');
      return;
    }
    setPushStatus('checking');
    setPushMessage(null);
    try {
      const config = await notificationsApi.webConfig();
      if (!config.enabled || !config.publicKey) {
        setPushStatus('error');
        setPushMessage('الإشعارات غير مفعّلة على الخادم.');
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushStatus('denied');
        setPushMessage('لم تمنح إذن الإشعارات. يمكنك تفعيله من إعدادات المتصفح.');
        return;
      }
      const registration = await navigator.serviceWorker.register('/sw.js');
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.publicKey),
        }));
      const json = subscription.toJSON();
      const endpoint = json.endpoint ?? subscription.endpoint;
      const p256dh = json.keys?.p256dh;
      const auth = json.keys?.auth;
      if (!endpoint || !p256dh || !auth) {
        setPushStatus('error');
        setPushMessage('تعذر قراءة بيانات الاشتراك.');
        return;
      }
      await notificationsApi.subscribePush({
        platform: 'WEB',
        token: endpoint,
        endpoint,
        keys: { p256dh, auth },
      });
      setPushStatus('enabled');
      setPushMessage('تم تفعيل الإشعارات على هذا الجهاز.');
    } catch (err) {
      setPushStatus('error');
      setPushMessage(messageOf(err));
    }
  }, []);

  const disablePush = useCallback(async () => {
    try {
      const registration = await navigator.serviceWorker?.getRegistration('/sw.js');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await notificationsApi.unsubscribePush(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setPushStatus('idle');
      setPushMessage('تم إيقاف الإشعارات على هذا الجهاز.');
    } catch (err) {
      setPushStatus('error');
      setPushMessage(messageOf(err));
    }
  }, []);

  const value = useMemo(
    () => ({
      items,
      unreadCount,
      nextCursor,
      loading,
      loadingMore,
      error,
      wsConnected,
      pushStatus,
      pushMessage,
      refresh,
      loadMore,
      markRead,
      markAllRead,
      remove,
      enablePush,
      disablePush,
    }),
    [
      items,
      unreadCount,
      nextCursor,
      loading,
      loadingMore,
      error,
      wsConnected,
      pushStatus,
      pushMessage,
      refresh,
      loadMore,
      markRead,
      markAllRead,
      remove,
      enablePush,
      disablePush,
    ],
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export function useNotifications(): NotificationValue {
  const value = useContext(NotificationContext);
  if (!value) throw new Error('useNotifications must be used inside NotificationProvider');
  return value;
}
