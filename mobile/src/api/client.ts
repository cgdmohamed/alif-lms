import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getDeviceId } from './deviceId';
import type {
  NotificationDto,
  NotificationPage,
  PushSubscriptionSummary,
  RtcToken,
  Session,
} from './types';

const configuredUrl =
  (process.env.EXPO_PUBLIC_API_URL?.trim() || undefined) ??
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ??
  'http://localhost:4000/api/v1';
export const API_URL = configuredUrl.replace(/\/$/, '');
/** Turns a server-issued media path (`/media/...`) into an absolute URL. */
export function resolveMediaUrl(mediaUrl?: string | null): string | null {
  if (!mediaUrl) return null;
  if (/^https?:\/\//i.test(mediaUrl)) return mediaUrl;
  if (!/^\/media\//.test(mediaUrl)) return null;
  return `${API_URL.replace(/\/api\/v1\/?$/, '')}${mediaUrl}`;
}

/** The lesson player uses the same resolver; both covers and videos live under /media. */
export const resolveVideoUrl = resolveMediaUrl;

const SESSION_KEY = 'alif.mobile.session';
type Listener = () => void;
const listeners = new Set<Listener>();
let session: Session | null = null;
let refreshInFlight: Promise<Session | null> | null = null;

function notify() {
  listeners.forEach((listener) => listener());
}

/**
 * Session tokens live in the OS keychain (expo-secure-store) on native
 * platforms; the web build keeps AsyncStorage since SecureStore is native-only.
 */
const isNative = Platform.OS === 'ios' || Platform.OS === 'android';

export async function initSession(): Promise<Session | null> {
  try {
    if (isNative) {
      const raw = await SecureStore.getItemAsync(SESSION_KEY);
      session = raw ? (JSON.parse(raw) as Session) : null;
    } else {
      const raw = await AsyncStorage.getItem(SESSION_KEY);
      session = raw ? (JSON.parse(raw) as Session) : null;
    }
  } catch {
    session = null;
  }
  notify();
  return session;
}

export function getSession(): Session | null {
  return session;
}

export function subscribeSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function saveSession(next: Session | null): Promise<void> {
  session = next;
  try {
    const raw = next ? JSON.stringify(next) : null;
    if (isNative) {
      if (raw) await SecureStore.setItemAsync(SESSION_KEY, raw);
      else await SecureStore.deleteItemAsync(SESSION_KEY);
    } else {
      if (raw) await AsyncStorage.setItem(SESSION_KEY, raw);
      else await AsyncStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Keep the in-memory session even if persistent storage is unavailable.
  }
  notify();
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
  }
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
};

async function parseError(response: Response): Promise<ApiError> {
  try {
    const payload = (await response.json()) as { error?: { message?: string; code?: string } };
    return new ApiError(
      payload.error?.message ?? `طلب غير ناجح (${response.status})`,
      response.status,
      payload.error?.code ?? 'REQUEST_FAILED',
    );
  } catch {
    return new ApiError(`تعذر الاتصال بالسيرفر (${response.status})`, response.status, 'REQUEST_FAILED');
  }
}

/** Null means the server rejected the refresh token; other failures throw. */
async function refreshSession(): Promise<Session | null> {
  if (refreshInFlight) return refreshInFlight;
  const current = session;
  if (!current?.refreshToken) return null;
  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: current.refreshToken }),
      });
      // Only a rejected token ends the session. A rate limit or server error
      // says nothing about it, so keep it and let the caller retry.
      if ([400, 401, 403].includes(response.status)) return null;
      if (!response.ok) throw await parseError(response);
      const next = (await response.json()) as Session;
      await saveSession(next);
      return next;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('تعذر الاتصال بالخادم. تحقق من عنوان API والشبكة.', 0, 'NETWORK');
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

/** JSON call with automatic refresh and human-readable Arabic errors. */
export async function api<T>(path: string, options: ApiOptions = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && session?.accessToken) {
    headers.Authorization = `Bearer ${session.accessToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new ApiError('تعذر الاتصال بالسيرفر. تحقق من عنوان API والشبكة.', 0, 'NETWORK');
  }

  if (response.status === 401 && options.auth !== false && retry) {
    if (await refreshSession()) return api<T>(path, options, false);
    await saveSession(null);
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

/**
 * One-off call with an explicit bearer token. Used for the individual
 * profile-selection exchange: the customer token is attached here inline
 * and never published through saveSession — publishing it would trigger
 * /auth/me (which 401s on customer tokens), the school refresh path, and
 * the Navigator's isStudentSession on a session without `user`.
 */
export async function apiWithToken<T>(
  path: string,
  token: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'POST',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new ApiError('تعذر الاتصال بالسيرفر. تحقق من عنوان API والشبكة.', 0, 'NETWORK');
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

/** Multipart call for assignment file hand-ins, with the same token refresh as api(). */
export async function apiForm<T>(path: string, form: FormData, retry = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (session?.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { method: 'POST', headers, body: form });
  } catch {
    throw new ApiError('تعذر الاتصال بالسيرفر. تحقق من عنوان API والشبكة.', 0, 'NETWORK');
  }
  if (response.status === 401 && retry) {
    if (await refreshSession()) return apiForm<T>(path, form, false);
    await saveSession(null);
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// Live rooms
// ---------------------------------------------------------------------------

/** POST /live/sessions/:id/token with the device-scoped participant identity. */
export async function getLiveSessionToken(sessionId: string): Promise<RtcToken> {
  const deviceId = await getDeviceId();
  return api<RtcToken>(`/live/sessions/${encodeURIComponent(sessionId)}/token`, {
    method: 'POST',
    body: { deviceId },
  });
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export type NotificationListParams = {
  cursor?: string | null;
  limit?: number;
  unreadOnly?: boolean;
};

/** GET /notifications — newest first, cursor is the last notification id. */
export function listNotifications(params: NotificationListParams = {}): Promise<NotificationPage> {
  const query = new URLSearchParams({
    limit: String(params.limit ?? 20),
    unreadOnly: params.unreadOnly ? 'true' : 'false',
  });
  if (params.cursor) query.set('cursor', params.cursor);
  return api<NotificationPage>(`/notifications?${query.toString()}`);
}

export function getUnreadCount(): Promise<{ count: number }> {
  return api<{ count: number }>('/notifications/unread-count');
}

export function markNotificationRead(id: string): Promise<NotificationDto> {
  return api<NotificationDto>(`/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  });
}

export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return api<{ updated: number }>('/notifications/read-all', { method: 'POST' });
}

export function deleteNotification(id: string): Promise<{ deleted: boolean }> {
  return api<{ deleted: boolean }>(`/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** Register the current Expo push token for the signed-in user. */
export function subscribeExpoPush(token: string): Promise<PushSubscriptionSummary> {
  return api<PushSubscriptionSummary>('/notifications/push/subscribe', {
    method: 'POST',
    body: { platform: 'EXPO', token },
  });
}

export function unsubscribeExpoPush(token: string): Promise<{ revoked: boolean }> {
  return api<{ revoked: boolean }>('/notifications/push/subscribe', {
    method: 'DELETE',
    body: { token },
  });
}

/** Date/time follows the device locale, numbering system, and clock preference. */
export const formatDate = (value: string): string =>
  new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
