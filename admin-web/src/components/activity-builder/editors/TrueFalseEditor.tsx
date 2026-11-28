import { Check } from 'lucide-react';
import { cn } from 'cn';
import type { ActivityDefinition } from '../definition';

export function TrueFalseEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const correct = definition.answerSpec.kind === 'TRUE_FALSE' && definition.answerSpec.correctValue;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">الإجابة الصحيحة</p>
      <p className="text-xs text-muted-foreground">اختر «صح» أو «خطأ»؛ سيظهر للمتعلم زرّان فقط.</p>
      <div className="grid grid-cols-2 gap-2">
        {[
          { value: true, label: 'صح' },
          { value: false, label: 'خطأ' },
        ].map((choice) => (
          <button
            key={choice.label}
            type="button"
            aria-pressed={correct === choice.value}
            onClick={() =>
              onChange({
                config: definition.config,
                answerSpec: { kind: 'TRUE_FALSE', correctValue: choice.value },
              })
            }
            className={cn(
              'flex items-center justify-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium transition-colors',
              'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
              correct === choice.value
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-card hover:bg-accent/40',
            )}
          >
            {correct === choice.value ? <Check className="size-4" /> : null}
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
