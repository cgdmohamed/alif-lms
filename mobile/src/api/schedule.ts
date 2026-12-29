/** Arabic labels and ASCII digits (0123456789) shared by the live scheduler views. */

export const WEEKDAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

export function weekdayLabel(date: Date): string {
  return WEEKDAYS[(date.getDay() + 1) % WEEKDAYS.length];
}

export const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function dayLabel(key: string): string {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return `${weekdayLabel(date)} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** Day number and Arabic month for the compact schedule-date badge. */
export function scheduleBadge(value: string): { dayNumber: number; monthName: string } {
  const date = new Date(value);
  return { dayNumber: date.getDate(), monthName: MONTHS[date.getMonth()] };
}

/** Time follows the device locale and clock preference. */
export function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** Time follows the device locale and numbering system, for schedule cards. */
export function formatScheduleTime(value: string): string {
  return new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** Date and time follow the device locale. */
export function formatScheduleDateTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Human-readable duration from real seconds, with device-locale digits. */
export function formatDurationSeconds(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return '—';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 1) return `${Math.round(seconds).toLocaleString()} ث`;
  if (totalMinutes < 60) return `${totalMinutes.toLocaleString()} د`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours.toLocaleString()} س ${minutes.toLocaleString()} د` : `${hours.toLocaleString()} س`;
}

/** Seven days from Saturday of the week containing `anchor`. */
export function weekDays(anchor: Date): Date[] {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

/** Saturday-first calendar grid covering the whole month of `anchor`. */
export function monthDays(anchor: Date): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const leading = (first.getDay() + 1) % 7;
  const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((leading + daysInMonth) / 7) * 7;
  const start = new Date(first);
  start.setDate(start.getDate() - leading);
  return Array.from({ length: cells }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}
