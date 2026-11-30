import { useEffect, useState } from 'react';
import { Text } from '../ui/Typography';
import { styles } from '../../theme';

/** Arabic countdown with ASCII digits, independent of device locale. */
export function countdownLabel(scheduledAt: string, now: number): string {
  const remaining = new Date(scheduledAt).getTime() - now;
  if (remaining <= 0) return 'يبدأ الآن';
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days} يوم`);
  if (hours) parts.push(`${hours} ساعة`);
  if (minutes) parts.push(`${minutes} دقيقة`);
  if (!days && !hours) parts.push(`${seconds} ثانية`);
  return `يبدأ بعد ${parts.join(' و')}`;
}

/** Keeps the once-per-second countdown local so players never remount. */
export function CountdownText({ scheduledAt }: { scheduledAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <Text style={styles.tiny}>{countdownLabel(scheduledAt, now)}</Text>;
}
