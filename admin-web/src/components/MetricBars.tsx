import { useId } from 'react';

/**
 * Snapshot comparisons, never trends. Values and formatted labels are supplied
 * by the caller from complete API aggregates, not rows on a paginated page.
 * The visible definition list is also the accessible chart equivalent.
 */
export function MetricBars({
  items,
  description,
}: {
  items: Array<{ label: string; value: number; formatted: string }>;
  description: string;
}) {
  const id = useId();
  if (items.length === 0) return <p role="status" className="text-sm text-muted-foreground">لا توجد بيانات لهذه المقارنة في النطاق المحدد.</p>;
  const valid = items.every((item) => Number.isFinite(item.value) && item.value >= 0);
  if (!valid) return <p role="status" className="text-sm text-muted-foreground">المقارنة غير متاحة لأن بعض القيم غير صالحة.</p>;
  const max = Math.max(...items.map((item) => item.value));
  return (
    <figure aria-describedby={id} className="min-w-0">
      <figcaption id={id} className="mb-5 text-sm text-muted-foreground">{description}</figcaption>
      <dl className="grid gap-5">
        {items.map((item, index) => (
          <div key={item.label} className="min-w-0">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <dt className="text-sm font-medium">{item.label}</dt>
              <dd className="text-sm font-bold" dir="ltr">{item.formatted}</dd>
            </div>
            <div className="h-2 overflow-hidden rounded-md bg-muted" aria-hidden="true">
              <div
                className="h-full rounded-md"
                style={{ width: `${max > 0 ? item.value / max * 100 : 0}%`, backgroundColor: `var(--chart-${index % 3 + 1})` }}
              />
            </div>
          </div>
        ))}
      </dl>
      {max === 0 && <p className="mt-4 text-xs text-muted-foreground">جميع القيم الحالية تساوي صفراً.</p>}
    </figure>
  );
}
