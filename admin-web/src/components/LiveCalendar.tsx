import { useMemo } from 'react';
import { cn } from 'cn';
import { Button } from './ui';

const WEEKDAYS = ['سبت', 'أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];
const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

/** Local calendar day in `YYYY-MM-DD`; keeps grouping and labels in the same timezone. */
export function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function monthTitle(month: Date): string {
  return `${MONTHS[month.getMonth()]} ${month.getFullYear()}`;
}

export function dayLabel(key: string): string {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** Six-week Arabic RTL month grid with a per-day session count. */
export function LiveCalendar({
  month,
  selectedDay,
  sessions,
  onSelectDay,
}: {
  month: Date;
  selectedDay: string | null;
  sessions: Array<{ scheduledAt: string }>;
  onSelectDay: (day: string) => void;
}) {
  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    // Arabic weeks start on Saturday (getDay() === 6).
    const offset = (first.getDay() + 1) % 7;
    const start = new Date(first);
    start.setDate(start.getDate() - offset);
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return {
        key: dateKey(date),
        day: date.getDate(),
        inMonth: date.getMonth() === month.getMonth(),
      };
    });
  }, [month]);

  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const session of sessions) {
      const key = dateKey(new Date(session.scheduledAt));
      result.set(key, (result.get(key) ?? 0) + 1);
    }
    return result;
  }, [sessions]);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
        {WEEKDAYS.map((weekday) => <div key={weekday} className="py-1">{weekday}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1" role="grid" aria-label="جدول اللقاءات">
        {cells.map((cell) => {
          const count = counts.get(cell.key) ?? 0;
          const selected = cell.key === selectedDay;
          return (
            <Button
              key={cell.key}
              type="button"
              role="gridcell"
              size="sm"
              variant={selected ? 'default' : 'ghost'}
              aria-label={`${dayLabel(cell.key)} — ${count} لقاء`}
              aria-pressed={selected}
              onClick={() => onSelectDay(cell.key)}
              className={cn(
                'h-14 min-w-0 flex-col gap-0.5 px-1',
                // Out-of-month days use the muted foreground token instead of opacity
                // so contrast stays predictable for assistive tech and dark mode.
                !cell.inMonth && 'text-muted-foreground',
                count > 0 && !selected && 'bg-primary/5',
              )}
            >
              <span className="text-sm leading-none">{cell.day}</span>
              {count > 0 && <span className="text-[10px] leading-none opacity-80">{count} لقاء</span>}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
