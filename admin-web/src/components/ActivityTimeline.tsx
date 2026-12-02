import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from './ui';

export type ActivityTimelineItem = {
  id: string;
  at: string;
  typeLabel: string;
  label: ReactNode;
  icon: LucideIcon;
};

/** Shared chronological activity treatment for person and tenant profiles. */
export function ActivityTimeline({
  items,
  label,
  formatDate,
}: {
  items: ActivityTimelineItem[];
  label: string;
  formatDate: (value: string) => string;
}) {
  return (
    <ol className="m-0 list-none p-0" aria-label={label}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <li key={item.id} className="group relative flex min-w-0 gap-3 pb-6 last:pb-0 sm:gap-4">
            <span aria-hidden="true" className="absolute bottom-0 start-5 top-11 w-px bg-border group-last:hidden" />
            <span className="relative grid size-10 shrink-0 place-items-center rounded-md bg-secondary text-primary">
              <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <Badge tone="neutral">{item.typeLabel}</Badge>
                <time dateTime={item.at} className="text-xs leading-relaxed text-muted-foreground">
                  <bdi>{formatDate(item.at)}</bdi>
                </time>
              </div>
              <div className="mb-0 mt-2 text-sm leading-relaxed wrap-anywhere">{item.label}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
