import { useEffect, useRef, useState } from 'react';
import type { ActivityConfig } from '@alif/activities';
import { Plus, Trash2, WandSparkles } from 'lucide-react';
import { Button, Input } from '../../ui';
import type { ActivityDefinition } from '../definition';
import { GridCanvas } from '../GridCanvas';
import { generateCrossword } from '../grid-generator';

type WordRow = { id: string; word: string; clue: string };

const nextId = () => `w${Math.random().toString(36).slice(2, 9)}`;

export function CrosswordEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const [rows, setRows] = useState<WordRow[]>(() => {
    const config = definition.config;
    const spec = definition.answerSpec;
    if (config.kind === 'CROSSWORD' && spec.kind === 'CROSSWORD') {
      return spec.entries.map((entry) => ({
        id: entry.id,
        word: entry.answer,
        clue: config.clues.find((clue) => clue.id === entry.id)?.clue ?? '',
      }));
    }
    return [{ id: nextId(), word: '', clue: '' }];
  });
  const [salt, setSalt] = useState('');
  const firstRender = useRef(true);

  function regenerate(current: WordRow[], currentSalt = salt) {
    const generated = generateCrossword(current, currentSalt);
    onChange({
      config: {
        ...definition.config,
        kind: 'CROSSWORD',
        grid: generated.grid,
        clues: generated.clues,
      } as ActivityConfig,
      answerSpec: { kind: 'CROSSWORD', entries: generated.entries },
    });
  }

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const timer = window.setTimeout(() => regenerate(rows), 300);
    return () => window.clearTimeout(timer);
    // The generated definition feeds back through props; only teacher edits should regenerate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const entryPositions =
    definition.answerSpec.kind === 'CROSSWORD'
      ? definition.answerSpec.entries.flatMap((entry) => {
          const step = entry.direction === 'DOWN' ? [1, 0] : entry.direction === 'ACROSS' ? [0, 1] : entry.direction === 'DIAGONAL_DOWN' ? [1, 1] : [-1, 1];
          return Array.from({ length: entry.answer.length }, (_, index) => ({
            row: entry.start.row + step[0] * index,
            col: entry.start.col + step[1] * index,
          }));
        })
      : [];

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium">الكلمات والتلميحات</p>
        <p className="text-xs text-muted-foreground">
          اكتب الكلمات وتلميحاتها؛ سيتم وضعها في الشبكة وتوليد المواضع تلقائياً.
        </p>
      </div>
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={row.id} className="rounded-lg border bg-muted/20 p-2.5">
            <div className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-center text-xs text-muted-foreground">{index + 1}</span>
              <Input
                value={row.word}
                placeholder="الكلمة"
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
            <Input
              className="mt-2"
              value={row.clue}
              placeholder="التلميح الذي يراه المتعلم"
              aria-label={`تلميح الكلمة ${index + 1}`}
              onChange={(event) =>
                setRows((current) =>
                  current.map((item) => (item.id === row.id ? { ...item, clue: event.target.value } : item)),
                )
              }
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRows((current) => [...current, { id: nextId(), word: '', clue: '' }])}
        >
          <Plus /> كلمة جديدة
        </Button>
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">معاينة الشبكة</p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              const nextSalt = Math.random().toString(36).slice(2);
              setSalt(nextSalt);
              regenerate(rows, nextSalt);
            }}
          >
            <WandSparkles /> تحديث الشبكة
          </Button>
        </div>
        {definition.config.kind === 'CROSSWORD' ? (
          <GridCanvas grid={definition.config.grid} highlights={entryPositions} />
        ) : null}
      </div>
    </div>
  );
}
