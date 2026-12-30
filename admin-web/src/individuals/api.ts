/**
 * Lightweight API client for the individuals storefront. Manages the buyer
 * (customer) session separately from the staff session — different storage
 * key, different refresh endpoint, different token scope.
 */

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '')
  ?? 'http://localhost:4000/api/v1';

const SESSION_KEY = 'alif.customer.session';

/** Media is served by the API origin, not Vite's public route fallback. */
export function storefrontMediaUrl(value: string | null): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!value.startsWith('/media/')) return null;
  return `${API_URL.replace(/\/api\/v1$/, '')}${value}`;
}

export function storefrontPreviewVideoUrl(value: string): string {
  return value.startsWith('/storefront/catalog/') ? `${API_URL}${value}` : value;
}

export type CustomerSession = {
  accessToken: string;
  refreshToken: string;
  customer: {
    id: string;
    email: string;
    name: string;
    emailVerifiedAt: string | null;
  };
};

export type LearnerProfile = {
  id: string;
  name: string;
  grade: string | null;
  userId: string | null;
  createdAt: string;
};

export type AccountCourse = {
  courseId: string;
  title: string;
  slug: string | null;
  status: 'ACTIVE' | 'UPCOMING' | 'EXPIRED';
  expiresAt: string;
};

export type Account = {
  customer: { id: string; name: string; email: string; phone: string | null; emailVerifiedAt: string | null };
  pendingEmail: string | null;
  deletionRequestedAt: string | null;
  learners: Array<{ id: string; name: string; grade: string | null; courses: AccountCourse[] }>;
};

export type StorefrontCourse = {
  id: string;
  slug: string | null;
  title: string;
  description: string | null;
  coverUrl: string | null;
  targetAudience: string;
  lengthLabel: string;
  categories: string[];
  moduleCount: number;
  lessonCount: number;
  durationSeconds: number;
  modules?: Array<{
    id: string;
    title: string;
    lessonCount: number;
    lessons: Array<{
      id: string;
      title: string;
      kind: 'LESSON' | 'QUIZ' | 'ASSIGNMENT' | 'ACTIVITY';
      type: 'VIDEO' | 'TEXT' | 'LIVE' | 'LIVE_RECORDING';
      publicPreview: boolean;
    }>;
  }>;
  pricing: {
    unitPriceHalalas: number;
    vatBasisPoints: number;
    subtotalHalalas: number;
    vatAmountHalalas: number;
    totalHalalas: number;
    periodMonths: number;
  };
};

export type DirectOrder = {
  id: string;
  number: string;
  status: 'DRAFT' | 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'REVOKED';
  kind: 'PURCHASE' | 'RENEWAL' | 'GIFT';
  quantity: number;
  unitPriceHalalas: number;
  vatBasisPoints: number;
  vatAmountHalalas: number;
  totalHalalas: number;
  periodMonths: number;
  paymentMethod: 'CASH' | 'GIFT';
  paymentNote: string | null;
  receiptRef: string | null;
  invoiceNumber: string | null;
  paidAt: string | null;
  createdAt: string;
  course: { id: string; title: string };
  seats: Array<{
    id: string;
    learnerProfileId: string;
    learnerName: string;
    accessExpiresAt: string;
  }>;
};

let session: CustomerSession | null = null;
let sessionLoaded = false;
const sessionListeners = new Set<() => void>();

function readStoredSession(): CustomerSession | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as CustomerSession) : null;
  } catch {
    return null;
  }
}

function notifySessionListeners(): void {
  for (const listener of sessionListeners) listener();
}

function onSessionStorage(event: StorageEvent): void {
  if (event.key !== SESSION_KEY) return;
  session = readStoredSession();
  sessionLoaded = true;
  notifySessionListeners();
}

/** Subscribe to login/logout/refresh changes (shared header, footer, pages). */
export function subscribeCustomerSession(listener: () => void): () => void {
  if (typeof window !== 'undefined' && sessionListeners.size === 0) {
    window.addEventListener('storage', onSessionStorage);
  }
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
    if (typeof window !== 'undefined' && sessionListeners.size === 0) {
      window.removeEventListener('storage', onSessionStorage);
    }
  };
}

/** Stable snapshot for `useSyncExternalStore` (null during static prerender). */
export function getCustomerSession(): CustomerSession | null {
  if (!sessionLoaded) {
    session = readStoredSession();
    sessionLoaded = true;
  }
  return session;
}

export function saveCustomerSession(next: CustomerSession | null): void {
  session = next;
  sessionLoaded = true;
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Keep in-memory even if localStorage is unavailable.
  }
  notifySessionListeners();
}

async function refreshCustomerSession(): Promise<CustomerSession | null> {
  const current = getCustomerSession();
  if (!current?.refreshToken) return null;
  try {
    const response = await fetch(`${API_URL}/storefront/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    if (!response.ok) {
      saveCustomerSession(null);
      return null;
    }
    const next = (await response.json()) as CustomerSession;
    saveCustomerSession(next);
    return next;
  } catch {
    return null;
  }
}

export class StorefrontError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

async function parseStorefrontError(response: Response): Promise<StorefrontError> {
  try {
    const body = await response.json();
    return new StorefrontError(
      response.status,
      body?.error?.message ?? 'تعذر إكمال الطلب. حاول مرة أخرى.',
      body?.error?.code,
    );
  } catch {
    return new StorefrontError(response.status, 'تعذر إكمال الطلب. حاول مرة أخرى.');
  }
}

export async function storeApi<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
  retry = true,
): Promise<T> {
  const current = getCustomerSession();
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const useAuth = options.auth !== false && current?.accessToken;
  if (useAuth) headers.Authorization = `Bearer ${current!.accessToken}`;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new StorefrontError(0, 'تعذر الاتصال بالسيرفر. تحقق من الشبكة.', 'NETWORK');
  }

  if (response.status === 401 && useAuth && retry) {
    const refreshed = await refreshCustomerSession();
    if (refreshed) return storeApi<T>(path, options, false);
    saveCustomerSession(null);
  }
  if (!response.ok) throw await parseStorefrontError(response);
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

/** Downloads a binary file (invoice PDF) with the customer token. */
export async function storeDownload(path: string): Promise<Blob> {
  const current = getCustomerSession();
  const headers: Record<string, string> = {};
  if (current?.accessToken) headers.Authorization = `Bearer ${current.accessToken}`;
  const response = await fetch(`${API_URL}${path}`, { headers });
  if (!response.ok) throw await parseStorefrontError(response);
  return response.blob();
}

export function formatHalalas(halalas: number): string {
  return `${(halalas / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ر.س`;
}
