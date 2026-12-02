import { useId } from 'react';

/** Accessible status distribution; the visible values are the chart equivalent. */
export function DistributionDonut({
  items,
  description,
  totalLabel,
}: {
  items: Array<{ label: string; value: number; formatted: string }>;
  description: string;
  totalLabel: string;
}) {
  const id = useId();
  if (!items.every((item) => Number.isFinite(item.value) && item.value >= 0)) {
    return <p role="status" className="text-sm text-muted-foreground">التوزيع غير متاح لأن بعض القيم غير صالحة.</p>;
  }
  const total = items.reduce((sum, item) => sum + item.value, 0);
  let cumulative = 0;
  return (
    <figure aria-describedby={id} className="min-w-0">
      <figcaption id={id} className="mb-5 text-sm text-muted-foreground">{description}</figcaption>
      <div className="flex flex-col items-center gap-5 min-[420px]:flex-row">
        {total > 0 && (
          <svg viewBox="0 0 42 42" className="size-32 shrink-0" aria-hidden="true">
            <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--muted)" strokeWidth="6" />
            {items.map((item, index) => {
              const percentage = item.value / total * 100;
              const offset = -cumulative;
              cumulative += percentage;
              return (
                <circle
                  key={item.label}
                  cx="21"
                  cy="21"
                  r="15.9155"
                  pathLength="100"
                  fill="none"
                  stroke={`var(--chart-${index % 5 + 1})`}
                  strokeWidth="6"
                  strokeDasharray={`${percentage} ${100 - percentage}`}
                  strokeDashoffset={offset}
                  transform="rotate(-90 21 21)"
                />
              );
            })}
            <text x="21" y="20" textAnchor="middle" fill="currentColor" fontSize="4.5" fontWeight="700">{totalLabel}</text>
            <text x="21" y="25" textAnchor="middle" fill="var(--muted-foreground)" fontSize="2.7">الإجمالي</text>
          </svg>
        )}
        <dl className="w-full min-w-0 flex-1 space-y-2">
          {items.map((item, index) => (
            <div key={item.label} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-sm">
              <span className="size-2.5 rounded-sm" style={{ backgroundColor: `var(--chart-${index % 5 + 1})` }} aria-hidden="true" />
              <dt className="min-w-0 wrap-anywhere">{item.label}</dt>
              <dd className="font-bold tabular-nums" dir="ltr">{item.formatted}</dd>
            </div>
          ))}
        </dl>
      </div>
      {total === 0 && <p className="mt-4 text-xs text-muted-foreground">جميع القيم الحالية تساوي صفراً.</p>}
    </figure>
  );
}
