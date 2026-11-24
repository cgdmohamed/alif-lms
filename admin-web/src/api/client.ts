import type { Session } from './types';

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
const STORAGE_KEY = 'alif.admin.session';
/** Turns a server-owned `/media/...` URL into a playable absolute URL. */
export function resolveMediaUrl(mediaUrl?: string | null): string | null {
  if (!mediaUrl) return null;
  if (/^https?:\/\//i.test(mediaUrl)) return mediaUrl;
  if (!/^\/media\//.test(mediaUrl)) return null;
  return `${API_URL.replace(/\/api\/v1\/?$/, '')}${mediaUrl}`;
}

/** Existing name kept for lesson players; both cover and lesson media use the same resolver. */
export const resolveLessonVideoUrl = resolveMediaUrl;

type Listener = () => void;
const listeners = new Set<Listener>();

function readStoredSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

let session = readStoredSession();

export const authStore = {
  get: () => session,
  set(next: Session | null) {
    session = next;
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Set false for public endpoints such as /auth/login. */
  auth?: boolean;
};

async function parseError(response: Response): Promise<ApiError> {
  let message = `طلب غير ناجح (${response.status})`;
  let code = 'REQUEST_FAILED';
  let details: unknown;
  try {
    const payload = (await response.json()) as {
      error?: { message?: string; code?: string; details?: unknown };
    };
    if (payload.error?.message) message = payload.error.message;
    if (payload.error?.code) code = payload.error.code;
    details = payload.error?.details;
  } catch {
    // Non-JSON error body — keep the fallback message.
  }
  return new ApiError(message, response.status, code, details);
}

async function refreshSession(): Promise<Session | null> {
  const current = authStore.get();
  if (!current?.refreshToken) return null;
  try {
    const response = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    if (!response.ok) return null;
    const next = (await response.json()) as Session;
    authStore.set(next);
    return next;
  } catch {
    return null;
  }
}

async function headers(options: ApiOptions): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (options.body !== undefined) result['Content-Type'] = 'application/json';
  if (options.auth !== false && authStore.get()?.accessToken) {
    result.Authorization = `Bearer ${authStore.get()?.accessToken}`;
  }
  return result;
}

/** JSON API call with transparent access-token refresh and Arabic error messages. */
export async function api<T>(path: string, options: ApiOptions = {}, retry = true): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    cache: 'no-store',
    headers: await headers(options),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (response.status === 401 && options.auth !== false && retry) {
    const renewed = await refreshSession();
    if (renewed) return api<T>(path, options, false);
    authStore.set(null);
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

/** Multipart upload with the same transparent access-token refresh as api(). */
export async function apiUpload<T>(path: string, body: FormData, retry = true): Promise<T> {
  const token = authStore.get()?.accessToken;
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    cache: 'no-store',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  });

  if (response.status === 401 && retry) {
    const renewed = await refreshSession();
    if (renewed) return apiUpload<T>(path, body, false);
    authStore.set(null);
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as T;
}

/** Authenticated file download (used for the invoice PDF). */
export async function apiDownload(path: string, filename: string, retry = true): Promise<void> {
  const response = await fetch(`${API_URL}${path}`, {
    cache: 'no-store',
    headers: await headers({}),
  });
  if (response.status === 401 && retry) {
    const renewed = await refreshSession();
    if (renewed) return apiDownload(path, filename, false);
    authStore.set(null);
  }
  if (!response.ok) throw await parseError(response);

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const sarToHalalas = (sar: string | number): number => Math.round(Number(sar) * 100);
export const formatSar = (halalas: number): string => `${(halalas / 100).toFixed(2)} ر.س`;
/** Arabic labels with ASCII digits (0123456789) on every locale. */
export const formatDate = (value?: string): string =>
  value
    ? new Date(value).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })
    : '—';

/** 24-hour clock with ASCII digits for timetable rows. */
export const formatTime = (value: string): string =>
  new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
