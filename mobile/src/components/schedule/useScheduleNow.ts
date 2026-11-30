import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * One clock for status/time-derived UI. It ticks on a timer and refreshes when
 * the app returns to the foreground, so lists never rely on a render-time
 * `Date.now()` that would go stale on screen.
 */
export function useScheduleNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = setInterval(refresh, intervalMs);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [intervalMs]);

  return now;
}
