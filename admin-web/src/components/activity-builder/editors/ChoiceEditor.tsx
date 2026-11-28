import { ACTIVITY_LIMITS, type ActivityConfig } from '@alif/activities';
import { Check, Plus, Trash2 } from 'lucide-react';
import { Button, Input } from '../../ui';
import { withConfig, type ActivityDefinition } from '../definition';

type ChoiceKind = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'POLL';

export function ChoiceEditor({
  kind,
  definition,
  onChange,
}: {
  kind: ChoiceKind;
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const config = definition.config as Extract<ActivityConfig, { kind: ChoiceKind }>;
  const spec = definition.answerSpec;
  const options = config.options;
  const setOptions = (next: string[]) =>
    onChange(withConfig(definition, { ...config, options: next } as ActivityConfig));
  const hasKey = kind !== 'POLL';

  return (
    <div className="space-y-2">
      <div>
        <p className="text-sm font-medium">الخيارات</p>
        <p className="text-xs text-muted-foreground">
          {hasKey
            ? 'اكتب الخيارات ثم اضغط على الخيار الصحيح — لا حاجة لأرقام أو إعدادات إضافية.'
            : 'أضف الخيارات التي يمكن للمتعلم اختيارها.'}
        </p>
      </div>
      {options.map((option, index) => {
        const correct =
          (spec.kind === 'SINGLE_CHOICE' && spec.correctIndex === index) ||
          (spec.kind === 'MULTIPLE_CHOICE' && spec.correctIndexes.includes(index));
        return (
          <div key={index} className="flex items-center gap-2">
            {hasKey ? (
              <Button
                type="button"
                size="icon-sm"
                variant={correct ? 'default' : 'outline'}
                aria-pressed={correct}
                aria-label={`تحديد الخيار ${index + 1} كإجابة صحيحة`}
                onClick={() => {
                  if (kind === 'SINGLE_CHOICE') {
                    onChange({ config, answerSpec: { kind, options, correctIndex: index } });
                  } else if (spec.kind === 'MULTIPLE_CHOICE') {
                    onChange({
                      config,
                      answerSpec: {
                        kind: 'MULTIPLE_CHOICE',
                        options,
                        correctIndexes: correct
                          ? spec.correctIndexes.filter((value) => value !== index)
                          : [...spec.correctIndexes, index].sort((left, right) => left - right),
                      },
                    });
                  }
                }}
              >
                <Check />
              </Button>
            ) : (
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">
                {index + 1}
              </span>
            )}
            <Input
              value={option}
              aria-label={`الخيار ${index + 1}`}
              placeholder={`الخيار ${index + 1}`}
              onChange={(event) => {
                const next = [...options];
                next[index] = event.target.value;
                setOptions(next);
              }}
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`حذف الخيار ${index + 1}`}
              disabled={options.length <= 2}
              onClick={() => {
                const next = options.filter((_, item) => item !== index);
                if (spec.kind === 'SINGLE_CHOICE') {
                  const correctIndex =
                    spec.correctIndex === index
                      ? Math.min(index, Math.max(0, next.length - 1))
                      : spec.correctIndex > index
                        ? spec.correctIndex - 1
                        : spec.correctIndex;
                  onChange({
                    config: { ...config, options: next } as ActivityConfig,
                    answerSpec: { kind: 'SINGLE_CHOICE', options: next, correctIndex },
                  });
                } else if (spec.kind === 'MULTIPLE_CHOICE') {
                  onChange(
                    withConfig(
                      { config, answerSpec: { ...spec, correctIndexes: spec.correctIndexes.filter((value) => value !== index).map((value) => (value > index ? value - 1 : value)) } },
                      { ...config, options: next } as ActivityConfig,
                    ),
                  );
                } else {
                  onChange(withConfig(definition, { ...config, options: next } as ActivityConfig));
                }
              }}
            >
              <Trash2 />
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={options.length >= ACTIVITY_LIMITS.maxOptions}
        onClick={() => setOptions([...options, `الخيار ${options.length + 1}`])}
      >
        <Plus /> خيار جديد
      </Button>
    </div>
  );
}
