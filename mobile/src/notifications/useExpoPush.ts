import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { subscribeExpoPush, unsubscribeExpoPush } from '../api/client';

const TOKEN_KEY = 'alif.mobile.expoPushToken';
let cachedToken: string | null = null;
// The server treats subscribe as an idempotent update-or-create, so one heal
// POST per app run repairs a server-side loss without hammering the API.
let subscribedThisRun = false;

type PermissionStatus = Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>;

/**
 * Why push is (or is not) working on this device. The inbox surfaces the
 * non-`active` states so a broken push setup is visible instead of silent.
 */
export type PushStatus =
  /** Signed out; nothing to register or report. */
  | 'off'
  /** Web or emulator: Expo push cannot work here, and nothing is wrong. */
  | 'unsupported'
  /** Real device where the user blocked notifications. */
  | 'denied'
  /**
   * Real device whose build cannot produce or register a token — missing EAS
   * `projectId`, missing Firebase/FCM config, or the server rejecting the
   * token. In-app notifications keep working.
   */
  | 'unconfigured'
  /** Permission granted and the token is registered with the server. */
  | 'active';

export type PushAccess = {
  /** Why push is off, or `active` when a token is registered. */
  status: PushStatus;
  canRequest: boolean;
  request: () => Promise<void>;
  openSettings: () => Promise<void>;
};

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
  // A later sign-in must be able to (re)claim this device token.
  subscribedThisRun = false;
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

/**
 * `prompt` controls whether the OS permission dialog may appear again. The
 * login-time registration prompts; later retries (app foregrounding) only
 * re-read the state so they never nag a user who already answered.
 */
async function ensurePermission(prompt: boolean): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'الإشعارات',
        importance: Notifications.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#4338F2',
      });
    } catch {
      // Older Android versions have no channels; continue with permission check.
    }
  }
  const current = await Notifications.getPermissionsAsync();
  if (hasPermission(current)) return true;
  if (!prompt && !current.canAskAgain) return false;
  const requested = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return hasPermission(requested);
}

function canUsePush(): boolean {
  return Platform.OS !== 'web' && Device.isDevice;
}

/**
 * Keeps one Expo token subscribed for the signed-in user. Push stays an
 * enhancement, never a login blocker; every failure state is surfaced to the
 * inbox (`status`) so the student — and QA — can tell whether push is active,
 * denied, or impossible on this build, and registration retries whenever the
 * app returns to the foreground.
 */
export function useExpoPush(enabled: boolean): PushAccess {
  const wasEnabled = useRef(false);
  const hasPrompted = useRef(false);
  const statusRef = useRef<PushStatus>('off');
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<PushStatus>('off');
  const [canRequest, setCanRequest] = useState(false);

  const applyStatus = useCallback((next: PushStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const request = useCallback(async () => {
    if (!canUsePush()) return;
    const granted = await ensurePermission(true);
    if (granted) setAttempt((value) => value + 1);
    else applyStatus('denied');
  }, [applyStatus]);

  const openSettings = useCallback(async () => {
    await Linking.openSettings();
  }, []);

  useEffect(() => {
    const previouslyEnabled = wasEnabled.current;
    wasEnabled.current = enabled;
    if (!enabled) {
      if (previouslyEnabled) void revokeExpoPushToken();
      applyStatus('off');
      setCanRequest(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        if (!canUsePush()) {
          applyStatus('unsupported');
          return;
        }
        const current = await Notifications.getPermissionsAsync();
        if (cancelled) return;
        setCanRequest(Boolean(current.canAskAgain) || hasPermission(current));
        if (!hasPermission(current)) {
          // First ask still happens at login; retries must not re-open the
          // system dialog once the OS has stopped allowing it.
          const granted = await ensurePermission(!hasPrompted.current);
          hasPrompted.current = true;
          if (cancelled) return;
          if (!granted) {
            applyStatus('denied');
            return;
          }
        }
        const projectId = easProjectId();
        if (!projectId) {
          // This build was made without EXPO_PROJECT_ID, so it cannot mint
          // Expo tokens at all — permanent until the next configured build.
          applyStatus('unconfigured');
          return;
        }
        let token: string;
        try {
          token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
        } catch {
          // Usually missing Firebase/FCM config in the build; possibly offline.
          applyStatus('unconfigured');
          return;
        }
        if (!token || cancelled) return;

        // The server upserts idempotently. Re-posting the same token once per
        // app run heals a server-side loss (fresh DB, failed revoke) instead
        // of trusting a locally cached token that the server may not have.
        if (subscribedThisRun && (await storedToken()) === token) {
          applyStatus('active');
          return;
        }
        try {
          await subscribeExpoPush(token);
        } catch {
          // Server unreachable or rejecting the token (e.g. still registered
          // to another account). Surface it and let the foreground retry heal
          // it as soon as the blocker is gone.
          applyStatus('unconfigured');
          return;
        }
        subscribedThisRun = true;
        if (cancelled) {
          await unsubscribeExpoPush(token).catch(() => undefined);
          return;
        }
        await setStoredToken(token);
        applyStatus('active');
      } catch {
        // Offline or push credentials not configured yet: keep using the app;
        // the foreground retry re-runs registration when conditions change.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, attempt, applyStatus]);

  // Returning to the app is the natural retry point: the network may be back,
  // or the user may have enabled notifications in system settings meanwhile.
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const current = statusRef.current;
      // 'off' while signed in means an unexpected early failure; retry it too.
      if (current === 'active' || current === 'unsupported') return;
      setAttempt((value) => value + 1);
    });
    return () => subscription.remove();
  }, [enabled]);

  return { status, canRequest, request, openSettings };
}
