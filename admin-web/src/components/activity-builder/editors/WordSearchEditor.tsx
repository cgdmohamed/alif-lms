import { useEffect, useRef, useState } from 'react';
import type { ActivityConfig, GridDirection } from '@alif/activities';
import { Plus, Trash2, WandSparkles } from 'lucide-react';
import { Button, Input, NativeSelect } from '../../ui';
import type { ActivityDefinition } from '../definition';
import { GridCanvas } from '../GridCanvas';
import { generateWordSearch } from '../grid-generator';

type WordRow = { id: string; word: string };
const DIRECTIONS: Array<{ value: GridDirection; label: string }> = [
  { value: 'ACROSS', label: 'أفقي' },
  { value: 'DOWN', label: 'عمودي' },
  { value: 'DIAGONAL_DOWN', label: 'مائل ↓' },
  { value: 'DIAGONAL_UP', label: 'مائل ↑' },
];
const nextId = () => `w${Math.random().toString(36).slice(2, 9)}`;

export function WordSearchEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const [rows, setRows] = useState<WordRow[]>(() => {
    if (definition.config.kind === 'WORD_SEARCH') {
      return definition.config.targets.map((target) => ({ id: target.id, word: target.label }));
    }
    return [{ id: nextId(), word: '' }];
  });
  const [size, setSize] = useState(() =>
    definition.config.kind === 'WORD_SEARCH' ? definition.config.grid.length : 12,
  );
  const [directions, setDirections] = useState<GridDirection[]>(() => {
    if (definition.answerSpec.kind === 'WORD_SEARCH' && definition.answerSpec.words.length > 0) {
      return Array.from(new Set(definition.answerSpec.words.map((word) => word.direction)));
    }
    return ['ACROSS', 'DOWN', 'DIAGONAL_DOWN'];
  });
  const [salt, setSalt] = useState('');
  const firstRender = useRef(true);

  function regenerate(
    current = rows,
    currentSize = size,
    currentDirections = directions,
    currentSalt = salt,
  ) {
    const generated = generateWordSearch(current, currentSize, currentDirections, currentSalt);
    onChange({
      config: {
        ...definition.config,
        kind: 'WORD_SEARCH',
        grid: generated.grid,
        targets: generated.targets,
      } as ActivityConfig,
      answerSpec: { kind: 'WORD_SEARCH', words: generated.words },
    });
  }

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const timer = window.setTimeout(() => regenerate(), 300);
    return () => window.clearTimeout(timer);
    // Regeneration is driven by teacher inputs; the resulting definition is write-only here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, size, directions]);

  const highlights =
    definition.answerSpec.kind === 'WORD_SEARCH'
      ? definition.answerSpec.words.flatMap((word) => {
          const step =
            word.direction === 'ACROSS'
              ? [0, 1]
              : word.direction === 'DOWN'
                ? [1, 0]
                : word.direction === 'DIAGONAL_DOWN'
                  ? [1, 1]
                  : [-1, 1];
          return Array.from({ length: word.value.length }, (_, index) => ({
            row: word.start.row + step[0] * index,
            col: word.start.col + step[1] * index,
          }));
        })
      : [];

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium">الكلمات المطلوبة</p>
        <p className="text-xs text-muted-foreground">أدخل الكلمات؛ سيتم إخفاؤها في الشبكة تلقائياً.</p>
      </div>
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={row.id} className="flex items-center gap-2">
            <span className="w-6 shrink-0 text-center text-xs text-muted-foreground">{index + 1}</span>
            <Input
              value={row.word}
              placeholder="كلمة للبحث"
              aria-label={`الكلمة ${index + 1}`}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item) => (item.id === row.id ? { ...item, word: event.target.value } : item)),
                )
              }
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`حذف الكلمة ${index + 1}`}
              onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRows((current) => [...current, { id: nextId(), word: '' }])}
        >
          <Plus /> كلمة جديدة
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="word-search-size">
            حجم الشبكة
          </label>
          <NativeSelect
            id="word-search-size"
            value={size}
            onChange={(event) => {
              const next = Number(event.target.value);
              setSize(next);
              regenerate(rows, next, directions);
            }}
          >
            {[8, 10, 12, 14, 16, 20].map((value) => (
              <option key={value} value={value}>
                {value} × {value}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <p className="mb-1 text-sm font-medium">اتجاهات الكلمات</p>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {DIRECTIONS.map((direction) => (
              <label key={direction.value} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={directions.includes(direction.value)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...directions, direction.value]
                      : directions.filter((item) => item !== direction.value);
                    if (next.length === 0) return;
                    setDirections(next);
                    regenerate(rows, size, next);
                  }}
                />
                {direction.label}
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">معاينة الشبكة</p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              const nextSalt = Math.random().toString(36).slice(2);
              setSalt(nextSalt);
              regenerate(rows, size, directions, nextSalt);
            }}
          >
            <WandSparkles /> إعادة التوليد
          </Button>
        </div>
        {definition.config.kind === 'WORD_SEARCH' ? (
          <GridCanvas grid={definition.config.grid} highlights={highlights} />
        ) : null}
      </div>
    </div>
  );
}
