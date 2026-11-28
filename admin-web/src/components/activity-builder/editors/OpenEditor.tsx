import { Textarea } from '../../ui';
import type { ActivityDefinition } from '../definition';

export function OpenEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const guidance =
    definition.answerSpec.kind === 'OPEN' ? (definition.answerSpec.guidance ?? '') : '';
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">إرشادات للطالب</p>
      <p className="text-xs text-muted-foreground">
        اكتب ما توقع أن يتناوله الطالب في إجابته؛ سيُصحَّح هذا السؤال يدوياً.
      </p>
      <Textarea
        rows={5}
        value={guidance}
        placeholder="مثال: اشرح الفكرة في ثلاث جمل واذكر مثالاً..."
        aria-label="إرشادات للطالب"
        onChange={(event) =>
          onChange({
            config: definition.config,
            answerSpec: { kind: 'OPEN', guidance: event.target.value },
          })
        }
      />
    </div>
  );
}
