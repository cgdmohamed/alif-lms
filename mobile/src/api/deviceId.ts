import AsyncStorage from '@react-native-async-storage/async-storage';

const DEVICE_ID_KEY = 'alif.mobile.deviceId';
let cachedId: string | null = null;

function createRequestId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Short-lived key for retry-safe write requests; not persisted as identity. */
export { createRequestId };

function createDeviceId(): string {
  return createRequestId().replace(/^req-/, 'mobile-');
}

/**
 * Stable, app-local device identifier used only as the token endpoint's
 * participant scope. It is never rendered or logged.
 */
export async function getDeviceId(): Promise<string> {
  if (cachedId) return cachedId;
  try {
    const stored = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (stored) {
      cachedId = stored;
      return stored;
    }
    const created = createDeviceId();
    await AsyncStorage.setItem(DEVICE_ID_KEY, created);
    cachedId = created;
    return created;
  } catch {
    // Storage may be unavailable; keep one value for the lifetime of the app run.
    cachedId ??= createDeviceId();
    return cachedId;
  }
}
