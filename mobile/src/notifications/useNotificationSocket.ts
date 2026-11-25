import { useEffect, useRef } from 'react';
import { API_URL } from '../api/client';
import type { RealtimeEvent } from '../api/types';

/** API_URL is /api/v1; the shared realtime hub listens on /ws at the same origin. */
export function notificationSocketUrl(): string {
  const origin = API_URL.replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
  return `${origin.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:')}/ws`;
}

/** Minimal /ws client: first frame authenticates, then notification events are forwarded. */
export function useNotificationSocket(
  token: string | null,
  onEvent: (event: RealtimeEvent) => void,
): void {
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!token || typeof WebSocket === 'undefined') return;
    let stopped = false;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const scheduleReconnect = () => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      const delay = Math.min(15000, 1000 * 2 ** attempt);
      attempt += 1;
      timer = setTimeout(connect, delay);
    };

    const connect = () => {
      if (stopped) return;
      try {
        socket = new WebSocket(notificationSocketUrl());
      } catch {
        scheduleReconnect();
        return;
      }
      const current = socket;
      current.onopen = () => {
        attempt = 0;
        try {
          current.send(JSON.stringify({ type: 'auth', token }));
        } catch {
          current.close();
        }
      };
      current.onmessage = (message) => {
        try {
          const event = JSON.parse(String(message.data)) as Partial<RealtimeEvent>;
          if (event && typeof event.type === 'string') onEventRef.current(event as RealtimeEvent);
        } catch {
          // Ignore malformed frames (including the auth:ok acknowledgement).
        }
      };
      current.onerror = () => {
        // onclose would schedule a second reconnect otherwise.
        current.onclose = null;
        if (socket === current) socket = null;
        try {
          current.close();
        } catch {
          // Nothing else to clean up.
        }
        scheduleReconnect();
      };
      current.onclose = () => {
        socket = null;
        scheduleReconnect();
      };
    };

    connect();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          socket.close();
        } catch {
          // Already closed.
        }
      }
    };
  }, [token]);
}
