import { isLiveActivityEventType } from '@alif/activities';
import type { RealtimeEvent } from '../api/types';

/**
 * The app already owns one authenticated /ws connection. Live rooms subscribe
 * here instead of opening a second socket for activity signaling.
 */
type Handler = (event: RealtimeEvent) => void;
const handlers = new Set<Handler>();

export function forwardLiveActivityEvent(event: RealtimeEvent): void {
  if (!isLiveActivityEventType(event.type)) return;
  for (const handler of handlers) handler(event);
}

export function subscribeLiveActivity(handler: Handler): () => void {
  handlers.add(handler);
  return () => handlers.delete(handler);
}
