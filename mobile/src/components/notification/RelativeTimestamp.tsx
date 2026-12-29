import { useEffect, useState } from 'react';
import { type StyleProp, type TextStyle } from 'react-native';
import { Text } from '../ui/Typography';
import { styles as themeStyles } from '../../theme';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// One shared ticker for every visible timestamp instead of a timer per card.
const listeners = new Set<(now: number) => void>();
let ticker: ReturnType<typeof setInterval> | null = null;

function countLabel(count: number, one: string, two: string, many: string): string {
  if (count === 1) return `${count.toLocaleString()} ${one}`;
  if (count === 2) return `${count.toLocaleString()} ${two}`;
  return `${count.toLocaleString()} ${many}`;
}

function absoluteLabel(date: Date): string {
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function relativeLabel(createdAt: string, now: number): { short: string; full: string } | null {
  const time = Date.parse(createdAt);
  if (Number.isNaN(time)) return null;
  const date = new Date(time);
  const full = absoluteLabel(date);
  const elapsed = Math.max(0, now - time);
  if (elapsed < MINUTE) return { short: 'الآن', full };
  if (elapsed < HOUR) {
    return { short: `قبل ${countLabel(Math.floor(elapsed / MINUTE), 'دقيقة', 'دقيقتين', 'دقائق')}`, full };
  }
  if (elapsed < DAY) {
    return { short: `قبل ${countLabel(Math.floor(elapsed / HOUR), 'ساعة', 'ساعتين', 'ساعات')}`, full };
  }
  const days = Math.floor(elapsed / DAY);
  if (days < 7) return { short: `قبل ${countLabel(days, 'يوم', 'يومين', 'أيام')}`, full };
  return {
    short: date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }),
    full,
  };
}

/** Freshness label derived from the existing createdAt field; no extra data needed. */
export function RelativeTimestamp({
  createdAt,
  style,
}: {
  createdAt: string;
  style?: StyleProp<TextStyle>;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    listeners.add(setNow);
    if (!ticker) {
      ticker = setInterval(() => {
        const value = Date.now();
        listeners.forEach((listener) => listener(value));
      }, 60_000);
    }
    return () => {
      listeners.delete(setNow);
      if (listeners.size === 0 && ticker) {
        clearInterval(ticker);
        ticker = null;
      }
    };
  }, []);

  const label = relativeLabel(createdAt, now);
  if (!label) return null;
  return (
    <Text style={[themeStyles.tiny, style]} accessibilityLabel={label.full}>
      {label.short}
    </Text>
  );
}
