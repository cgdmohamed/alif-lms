import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import type { Session } from './types';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } })
  .process?.env;
const configuredUrl =
  env?.EXPO_PUBLIC_API_URL ??
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ??
  'http://localhost:4000/api/v1';
export const API_URL = configuredUrl.replace(/\/$/, '');
const UPLOAD_MEDIA_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|m4v|webm|mov|ogv|ogg)$/i;

/** Resolves only upload keys and safe external URLs; Agora recording filenames stay internal. */
export function resolveVideoUrl(videoKey?: string): string | null {
  if (!videoKey) return null;
  if (/^https?:\/\//i.test(videoKey)) return videoKey;
  if (!UPLOAD_MEDIA_KEY.test(videoKey)) return null;
  const origin = API_URL.replace(/\/api\/v1\/?$/, '');
  return `${origin}/media/${encodeURIComponent(videoKey)}`;
}

const SESSION_KEY = 'alif.mobile.session';
type Listener = () => void;
const listeners = new Set<Listener>();
let session: Session | null = null;
let refreshInFlight: Promise<Session | null> | null = null;

function notify() {
  listeners.forEach((listener) => listener());
}

export async function initSession(): Promise<Session | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    session = raw ? (JSON.parse(raw) as Session) : null;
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
    if (next) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else await AsyncStorage.removeItem(SESSION_KEY);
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
  method?: 'GET' | 'POST' | 'PATCH';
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
      if (!response.ok) return null;
      const next = (await response.json()) as Session;
      await saveSession(next);
      return next;
    } catch {
      return null;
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

/** Gregorian date/time with ASCII digits (0123456789), independent of device locale. */
export const formatDate = (value: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(value));
