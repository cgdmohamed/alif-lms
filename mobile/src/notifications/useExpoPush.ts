import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { subscribeExpoPush, unsubscribeExpoPush } from '../api/client';

const TOKEN_KEY = 'alif.mobile.expoPushToken';
let cachedToken: string | null = null;

type PermissionStatus = Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>;

async function storedToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  try {
    cachedToken = await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    cachedToken = null;
  }
  return cachedToken;
}

async function setStoredToken(token: string | null): Promise<void> {
  cachedToken = token;
  try {
    if (token) await AsyncStorage.setItem(TOKEN_KEY, token);
    else await AsyncStorage.removeItem(TOKEN_KEY);
  } catch {
    // Keep the in-memory copy so logout can still try to revoke.
  }
}

/** Best-effort server-side revocation; called from logout and when auth is cleared. */
export async function revokeExpoPushToken(): Promise<void> {
  const token = await storedToken();
  if (!token) return;
  // Clear first so repeated logouts are no-ops even when offline.
  await setStoredToken(null);
  try {
    await unsubscribeExpoPush(token);
  } catch {
    // The server may be unreachable; the local subscription is already gone.
  }
}

function easProjectId(): string | null {
  const fromEas = Constants.easConfig?.projectId;
  const extra = Constants.expoConfig?.extra?.eas as { projectId?: unknown } | undefined;
  const fromManifest = typeof extra?.projectId === 'string' ? extra.projectId : null;
  return fromEas || fromManifest || null;
}

function hasPermission(status: PermissionStatus): boolean {
  return (
    status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

async function ensurePermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'الإشعارات',
        importance: Notifications.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#0f5132',
      });
    } catch {
      // Older Android versions have no channels; continue with permission check.
    }
  }
  const current = await Notifications.getPermissionsAsync();
  if (hasPermission(current)) return true;
  const requested = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return hasPermission(requested);
}

/**
 * Requests notification permission and keeps one Expo token subscribed for the
 * signed-in user. Web, simulators, denied permission and missing EAS credentials
 * are skipped silently; push is an enhancement, never a login blocker.
 */
export function useExpoPush(enabled: boolean): void {
  const wasEnabled = useRef(false);

  useEffect(() => {
    const previouslyEnabled = wasEnabled.current;
    wasEnabled.current = enabled;
    if (!enabled) {
      if (previouslyEnabled) void revokeExpoPushToken();
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        if (Platform.OS === 'web' || !Device.isDevice) return;
        if (!(await ensurePermission()) || cancelled) return;
        const projectId = easProjectId();
        if (!projectId) return;
        const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
        if (!token || cancelled) return;
        if ((await storedToken()) === token) return;

        await subscribeExpoPush(token);
        if (cancelled) {
          await unsubscribeExpoPush(token).catch(() => undefined);
          return;
        }
        await setStoredToken(token);
      } catch {
        // Permission denied, offline, or push credentials not configured yet.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled]);
}
