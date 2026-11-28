import { useState } from 'react';
import type { ActivityConfig } from '@alif/activities';
import { Plus, Shuffle, Trash2 } from 'lucide-react';
import { Button, Input } from '../../ui';
import type { ActivityDefinition } from '../definition';
import { seededRandom, shuffled } from '../random';

type Pair = { id: string; left: string; right: string };
const nextId = () => `p${Math.random().toString(36).slice(2, 9)}`;

export function MatchingEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const [pairs, setPairs] = useState<Pair[]>(() => {
    if (definition.answerSpec.kind === 'MATCHING') {
      return Object.entries(definition.answerSpec.correctPairs).map(([left, right]) => ({
        id: nextId(),
        left,
        right,
      }));
    }
    return [
      { id: nextId(), left: '', right: '' },
      { id: nextId(), left: '', right: '' },
    ];
  });
  const [autoShuffle, setAutoShuffle] = useState(true);
  const [seed, setSeed] = useState('initial');

  function apply(next: Pair[], shuffleAnswers = autoShuffle, currentSeed = seed) {
    const right = next.map((pair) => pair.right);
    const displayRight = shuffleAnswers
      ? shuffled(right, seededRandom(`${currentSeed}:${right.join('|')}`))
      : right;
    onChange({
      config: {
        ...definition.config,
        kind: 'MATCHING',
        left: next.map((pair) => pair.left),
        right: displayRight,
      } as ActivityConfig,
      answerSpec: {
        kind: 'MATCHING',
        correctPairs: Object.fromEntries(next.map((pair) => [pair.left, pair.right])),
      },
    });
  }

  function update(next: Pair[]) {
    setPairs(next);
    apply(next);
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium">الأزواج</p>
        <p className="text-xs text-muted-foreground">
          اكتب كل زوج في سطر؛ سيُخلط العمود الأيمن تلقائياً عند عرضه للمتعلم.
        </p>
      </div>
      {pairs.map((pair, index) => (
        <div key={pair.id} className="flex items-center gap-2">
          <span className="w-6 shrink-0 text-center text-xs text-muted-foreground">{index + 1}</span>
          <Input
            value={pair.left}
            placeholder="العنصر الأول"
            aria-label={`العنصر الأول في الزوج ${index + 1}`}
            onChange={(event) =>
              update(pairs.map((item) => (item.id === pair.id ? { ...item, left: event.target.value } : item)))
            }
          />
          <span className="text-muted-foreground">↔</span>
          <Input
            value={pair.right}
            placeholder="ما يقابله"
            aria-label={`العنصر الثاني في الزوج ${index + 1}`}
            onChange={(event) =>
              update(pairs.map((item) => (item.id === pair.id ? { ...item, right: event.target.value } : item)))
            }
          />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`حذف الزوج ${index + 1}`}
            disabled={pairs.length <= 2}
            onClick={() => update(pairs.filter((item) => item.id !== pair.id))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => update([...pairs, { id: nextId(), left: '', right: '' }])}
        >
          <Plus /> زوج جديد
        </Button>
        <label className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={autoShuffle}
            onChange={(event) => {
              setAutoShuffle(event.target.checked);
              apply(pairs, event.target.checked);
            }}
          />
          خلط تلقائي للإجابات
        </label>
        {autoShuffle ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              const nextSeed = Math.random().toString(36).slice(2);
              setSeed(nextSeed);
              apply(pairs, true, nextSeed);
            }}
          >
            <Shuffle /> خلط الآن
          </Button>
        ) : null}
      </div>
    </div>
  );
}
