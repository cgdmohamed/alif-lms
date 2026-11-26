import { api } from './client';
import type { LiveKitToken, LiveSession, Me, Session } from './types';

const DEVICE_ID_KEY = 'alif.admin.device-id';
let cachedDeviceId: string | null = null;

/** Stable per-browser id so repeated joins/renewals resolve to the same participant. */
function browserDeviceId(): string {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const stored = localStorage.getItem(DEVICE_ID_KEY);
    if (stored) {
      cachedDeviceId = stored;
      return stored;
    }
  } catch {
    // Storage may be unavailable; keep the id stable for this page session.
  }
  const generated =
    globalThis.crypto?.randomUUID?.() ??
    `browser-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  cachedDeviceId = generated;
  try {
    localStorage.setItem(DEVICE_ID_KEY, generated);
  } catch {
    // Storage may be unavailable; the in-memory id still covers this page session.
  }
  return generated;
}

/** Join grants are issued by the server; the browser never builds a token. */
export function requestJoinToken(sessionId: string): Promise<LiveKitToken> {
  return api<LiveKitToken>(`/live/sessions/${sessionId}/token`, {
    method: 'POST',
    body: { deviceId: browserDeviceId() },
  });
}

/** Mirrors the server's session-management authorization check. */
export function canManageLiveSession(
  session: LiveSession,
  me: Me | null,
  authSession: Session | null,
): boolean {
  if (me) {
    return (
      me.globalRole === 'PLATFORM_OWNER' ||
      me.id === session.instructorId ||
      me.memberships.some(
        (membership) =>
          membership.schoolId === session.schoolId && membership.role === 'SCHOOL_ADMIN',
      )
    );
  }
  return (
    authSession?.user.globalRole === 'PLATFORM_OWNER' ||
    authSession?.user.id === session.instructorId ||
    (authSession?.user.schoolId === session.schoolId &&
      authSession?.user.schoolRole === 'SCHOOL_ADMIN')
  );
}
