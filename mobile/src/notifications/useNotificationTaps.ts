import * as Notifications from 'expo-notifications';
import type { NotificationResponse } from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { asRecord, resolveNotificationTarget, type NotificationTarget } from './routes';

type Handlers = {
  onTarget: (target: NotificationTarget, data: Record<string, unknown>) => void;
  onReceived: (data: Record<string, unknown>) => void;
};

/** Cold-start taps can reach both the listener and the "last response" check. */
const handledResponses = new Set<string>();

function handleResponse(response: NotificationResponse, handlers: Handlers): void {
  const identifier = response.notification.request.identifier;
  if (handledResponses.has(identifier)) return;
  handledResponses.add(identifier);
  if (handledResponses.size > 40) {
    const oldest = handledResponses.values().next().value;
    if (oldest) handledResponses.delete(oldest);
  }
  const data = asRecord(response.notification.request.content.data) ?? {};
  handlers.onTarget(resolveNotificationTarget(data), data);
}

/**
 * Foreground banners/list, foreground delivery callbacks and tap deep links.
 * On web Expo notifications have no native transport, so registration is skipped.
 */
export function useNotificationTaps({
  enabled,
  onTarget,
  onReceived,
}: Handlers & { enabled: boolean }): void {
  const handlersRef = useRef<Handlers>({ onTarget, onReceived });
  useEffect(() => {
    handlersRef.current = { onTarget, onReceived };
  }, [onTarget, onReceived]);

  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;
    let active = true;

    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        }),
      });
    } catch {
      // Handler may already be set by another module; listeners still work.
    }

    const responseSubscription = Notifications.addNotificationResponseReceivedListener(
      (response) => handleResponse(response, handlersRef.current),
    );
    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const data = asRecord(notification.request.content.data) ?? {};
      handlersRef.current.onReceived(data);
    });

    // Background/terminated launch: the tap that opened the app is available here.
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!active || !response) return;
        handleResponse(response, handlersRef.current);
        void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      })
      .catch(() => undefined);

    return () => {
      active = false;
      responseSubscription.remove();
      receivedSubscription.remove();
    };
  }, [enabled]);
}
