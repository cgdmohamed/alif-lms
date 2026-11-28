import { cn } from 'cn';
import type { GridPosition } from '@alif/activities';

/** Compact visual check of generated grids; coordinates stay LTR inside an RTL page. */
export function GridCanvas({
  grid,
  highlights = [],
}: {
  grid: string[][];
  highlights?: GridPosition[];
}) {
  const marked = new Set(highlights.map((position) => `${position.row}:${position.col}`));
  const columns = grid[0]?.length ?? 0;
  return (
    <div dir="ltr" className="max-w-full overflow-auto rounded-lg border bg-muted/20 p-2">
      <div
        className="grid w-fit gap-0.5"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1.75rem))` }}
        role="img"
        aria-label="معاينة شبكة النشاط"
      >
        {grid.flatMap((row, rowIndex) =>
          row.map((cell, colIndex) => {
            const key = `${rowIndex}:${colIndex}`;
            return (
              <div
                key={key}
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-sm border text-xs',
                  marked.has(key)
                    ? 'border-primary/40 bg-primary/15 font-semibold text-primary'
                    : 'border-border/70 bg-card text-foreground',
                )}
              >
                {cell || '·'}
              </div>
            );
          }),
        )}
      </div>
    </div>
  );
}
