import { useEffect, useState } from 'react';
import {
  blankPassage,
  emptyAnswer,
  type ActivityAnswer,
  type ActivityConfig,
  type ActivityKind,
} from '@alif/activities';
import { Badge, Input, Textarea } from '../ui';
import { cn } from 'cn';
import type { ActivityDefinition } from './definition';

const KIND_TITLES: Record<ActivityKind, string> = {
  SINGLE_CHOICE: 'اختر الإجابة الصحيحة',
  MULTIPLE_CHOICE: 'اختر كل الإجابات الصحيحة',
  TRUE_FALSE: 'صح أم خطأ',
  CROSSWORD: 'الكلمات المتقاطعة',
  WORD_SEARCH: 'ابحث عن الكلمات',
  MATCHING: 'طابق بين العناصر',
  ORDERING: 'رتّب العناصر',
  FILL_IN_THE_BLANKS: 'املأ الفراغات',
  POLL: 'شارك برأيك',
  OPEN: 'إجابة مفتوح',
};

const formatSeconds = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

function ChoiceButton({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-start text-sm transition-colors',
        selected ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-accent/40',
      )}
    >
      <span
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-full border',
          selected ? 'border-primary bg-primary' : 'border-input',
        )}
      >
        {selected ? <span className="size-2 rounded-full bg-primary-foreground" /> : null}
      </span>
      <span className="min-w-0">{label}</span>
    </button>
  );
}

/**
 * Browser mirror of the native learner player: same contracts, same controls,
 * no scoring or persistence. Used by both standalone and quiz builders.
 */
export function ActivityPreview({ definition }: { definition: ActivityDefinition }) {
  const config = definition.config;
  const [answer, setAnswer] = useState<ActivityAnswer>(() => emptyAnswer(config.kind));
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    setAnswer(emptyAnswer(config.kind));
  }, [config.kind]);

  useEffect(() => {
    if (!config.timeLimitSeconds) {
      setRemaining(null);
      return;
    }
    const started = Date.now();
    const update = () =>
      setRemaining(Math.max(0, config.timeLimitSeconds! - Math.floor((Date.now() - started) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [config.kind, config.timeLimitSeconds]);

  let fields = null;
  if (config.kind === 'SINGLE_CHOICE' || config.kind === 'POLL') {
    const selected = answer.kind === 'SINGLE_CHOICE' ? answer.choiceIndex : answer.kind === 'POLL' ? answer.optionIndex : null;
    fields = config.options.map((option, index) => (
      <ChoiceButton
        key={index}
        label={option}
        selected={selected === index}
        onClick={() =>
          setAnswer(
            config.kind === 'POLL'
              ? { kind: 'POLL', optionIndex: index }
              : { kind: 'SINGLE_CHOICE', choiceIndex: index },
          )
        }
      />
    ));
  } else if (config.kind === 'MULTIPLE_CHOICE' && answer.kind === 'MULTIPLE_CHOICE') {
    fields = config.options.map((option, index) => (
      <ChoiceButton
        key={index}
        label={option}
        selected={answer.choiceIndexes.includes(index)}
        onClick={() =>
          setAnswer({
            ...answer,
            choiceIndexes: answer.choiceIndexes.includes(index)
              ? answer.choiceIndexes.filter((value) => value !== index)
              : [...answer.choiceIndexes, index],
          })
        }
      />
    ));
  } else if (config.kind === 'TRUE_FALSE') {
    fields = [true, false].map((value) => (
      <ChoiceButton
        key={String(value)}
        label={value ? 'صح' : 'خطأ'}
        selected={answer.kind === 'TRUE_FALSE' && answer.value === value}
        onClick={() => setAnswer({ kind: 'TRUE_FALSE', value })}
      />
    ));
  } else if (config.kind === 'CROSSWORD' && answer.kind === 'CROSSWORD') {
    fields = config.clues.map((clue, index) => (
      <div key={clue.id} className="space-y-1">
        <label className="text-sm" htmlFor={`preview-clue-${clue.id}`}>
          {index + 1}. {clue.clue || `كلمة ${clue.length} أحرف`}
        </label>
        <Input
          id={`preview-clue-${clue.id}`}
          value={answer.entries[clue.id] ?? ''}
          placeholder="اكتب الكلمة"
          onChange={(event) =>
            setAnswer({ ...answer, entries: { ...answer.entries, [clue.id]: event.target.value } })
          }
        />
      </div>
    ));
  } else if (config.kind === 'WORD_SEARCH' && answer.kind === 'WORD_SEARCH') {
    fields = (
      <>
        <div dir="ltr" className="space-y-1 rounded-lg border bg-muted/20 p-3 font-mono text-sm tracking-widest">
          {config.grid.map((row, index) => (
            <div key={index}>{row.join(' ')}</div>
          ))}
        </div>
        {config.targets.map((target) => (
          <ChoiceButton
            key={target.id}
            label={target.label}
            selected={answer.selectedWordIds.includes(target.id)}
            onClick={() =>
              setAnswer({
                ...answer,
                selectedWordIds: answer.selectedWordIds.includes(target.id)
                  ? answer.selectedWordIds.filter((id) => id !== target.id)
                  : [...answer.selectedWordIds, target.id],
              })
            }
          />
        ))}
      </>
    );
  } else if (config.kind === 'MATCHING' && answer.kind === 'MATCHING') {
    fields = config.left.map((left) => (
      <div key={left} className="space-y-1">
        <label className="text-sm" htmlFor={`preview-match-${left}`}>{left}</label>
        <Input
          id={`preview-match-${left}`}
          placeholder={config.right.join(' / ')}
          value={answer.pairs[left] ?? ''}
          onChange={(event) => setAnswer({ ...answer, pairs: { ...answer.pairs, [left]: event.target.value } })}
        />
      </div>
    ));
  } else if (config.kind === 'ORDERING' && answer.kind === 'ORDERING') {
    fields = config.items.map((_, index) => (
      <div key={index} className="flex items-center gap-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs text-primary">
          {index + 1}
        </span>
        <Input
          aria-label={`العنصر رقم ${index + 1}`}
          value={answer.orderedIds[index] ?? ''}
          onChange={(event) => {
            const ordered = [...answer.orderedIds];
            ordered[index] = event.target.value;
            setAnswer({ ...answer, orderedIds: ordered });
          }}
        />
      </div>
    ));
  } else if (config.kind === 'FILL_IN_THE_BLANKS' && answer.kind === 'FILL_IN_THE_BLANKS') {
    const passage = blankPassage(config as Extract<ActivityConfig, { kind: 'FILL_IN_THE_BLANKS' }>);
    fields = (
      <>
        {passage ? <p className="rounded-lg border bg-muted/30 p-3 text-sm leading-7">{passage}</p> : null}
        {config.blankIds.map((id, index) => (
          <div key={id} className="space-y-1">
            <label className="text-sm" htmlFor={`preview-blank-${id}`}>الفراغ {index + 1}</label>
            <Input
              id={`preview-blank-${id}`}
              value={answer.blanks[id] ?? ''}
              onChange={(event) =>
                setAnswer({ ...answer, blanks: { ...answer.blanks, [id]: event.target.value } })
              }
            />
          </div>
        ))}
      </>
    );
  } else if (config.kind === 'OPEN' && answer.kind === 'OPEN') {
    fields = (
      <Textarea
        rows={4}
        aria-label="إجابتك"
        placeholder="اكتب إجابتك هنا..."
        value={answer.text}
        onChange={(event) => setAnswer({ ...answer, text: event.target.value })}
      />
    );
  }

  return (
    <div dir="rtl" className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">{KIND_TITLES[config.kind]}</p>
          <p className="text-xs text-muted-foreground">كما سيظهر للمتعلم داخل التطبيق</p>
        </div>
        <div className="flex items-center gap-2">
          {remaining !== null ? (
            <Badge tone="warning" dir="ltr">الوقت: {formatSeconds(remaining)}</Badge>
          ) : null}
          <Badge tone="info">معاينة مباشرة</Badge>
        </div>
      </div>
      <div className="space-y-2">{fields}</div>
      <p className="border-t pt-2 text-xs text-muted-foreground">
        المعاينة تفاعلية للتجربة فقط — لا تُحفظ الإجابات ولا تُحتسب درجة.
      </p>
    </div>
  );
}
