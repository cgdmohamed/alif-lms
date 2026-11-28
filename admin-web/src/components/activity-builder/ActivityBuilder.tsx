import {
  NORMALIZATION_PRESETS,
  type ActivityConfig,
  type ActivityKind,
  type NormalizationPreset,
} from '@alif/activities';
import { Field, Input, NativeSelect, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '../ui';
import { ActivityPreview } from './ActivityPreview';
import { ActivityTypePicker } from './ActivityTypePicker';
import { makeDefinition, validateDefinition, withConfig, type ActivityDefinition } from './definition';
import { BlanksEditor } from './editors/BlanksEditor';
import { ChoiceEditor } from './editors/ChoiceEditor';
import { CrosswordEditor } from './editors/CrosswordEditor';
import { MatchingEditor } from './editors/MatchingEditor';
import { OpenEditor } from './editors/OpenEditor';
import { OrderingEditor } from './editors/OrderingEditor';
import { TrueFalseEditor } from './editors/TrueFalseEditor';
import { WordSearchEditor } from './editors/WordSearchEditor';

function KindEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  switch (definition.config.kind) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_CHOICE':
    case 'POLL':
      return <ChoiceEditor kind={definition.config.kind} definition={definition} onChange={onChange} />;
    case 'TRUE_FALSE':
      return <TrueFalseEditor definition={definition} onChange={onChange} />;
    case 'CROSSWORD':
      return <CrosswordEditor definition={definition} onChange={onChange} />;
    case 'WORD_SEARCH':
      return <WordSearchEditor definition={definition} onChange={onChange} />;
    case 'MATCHING':
      return <MatchingEditor definition={definition} onChange={onChange} />;
    case 'ORDERING':
      return <OrderingEditor definition={definition} onChange={onChange} />;
    case 'FILL_IN_THE_BLANKS':
      return <BlanksEditor definition={definition} onChange={onChange} />;
    case 'OPEN':
      return <OpenEditor definition={definition} onChange={onChange} />;
  }
}

/** API-free builder core: usable from the standalone editor and from quiz questions. */
export function ActivityBuilder({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const config = definition.config;
  const errors = validateDefinition(definition);
  const patch = (value: Partial<ActivityConfig>) =>
    onChange(withConfig(definition, { ...config, ...value } as ActivityConfig));

  return (
    <div className="space-y-4" dir="rtl">
      <section>
        <p className="mb-2 text-sm font-medium">اختر نوع النشاط</p>
        <ActivityTypePicker
          value={config.kind}
          onChange={(kind: ActivityKind) => onChange(makeDefinition(kind))}
        />
      </section>

      <Tabs defaultValue="build" dir="rtl">
        <TabsList>
          <TabsTrigger value="build">إعداد النشاط</TabsTrigger>
          <TabsTrigger value="preview">معاينة المتعلم</TabsTrigger>
        </TabsList>
        <TabsContent value="build" className="mt-3 space-y-4">
          <section className="rounded-lg border bg-muted/20 p-3">
            <div key={config.kind}>
              <KindEditor definition={definition} onChange={onChange} />
            </div>
          </section>
          <details className="rounded-lg border bg-card p-3">
            <summary className="cursor-pointer text-sm font-medium">إعدادات إضافية (اختياري)</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="طريقة المشاركة">
                <NativeSelect
                  value={config.participantMode}
                  onChange={(event) => patch({ participantMode: event.target.value as 'INDIVIDUAL' | 'GROUP' })}
                >
                  <option value="INDIVIDUAL">فردي</option>
                  <option value="GROUP">مجموعات</option>
                </NativeSelect>
              </Field>
              <Field label="تسامح الإجابات مع العربية">
                <NativeSelect
                  value={config.normalization?.foldAlef ? 'ACADEMIC_ARABIC' : config.normalization ? 'STRICT' : 'NONE'}
                  onChange={(event) => {
                    const preset = event.target.value as NormalizationPreset | 'NONE';
                    patch({
                      normalization: preset === 'NONE' ? undefined : NORMALIZATION_PRESETS[preset],
                    });
                  }}
                >
                  <option value="STRICT">افتراضي</option>
                  <option value="ACADEMIC_ARABIC">تسامح أكاديمي</option>
                  <option value="NONE">بدون تطبيع</option>
                </NativeSelect>
              </Field>
              <Field label="الوقت بالثواني" hint="اتركه فارغاً بلا مؤقت">
                <Input
                  type="number"
                  min={1}
                  max={86400}
                  value={config.timeLimitSeconds ?? ''}
                  placeholder="بدون وقت محدد"
                  onChange={(event) =>
                    patch({
                      timeLimitSeconds: event.target.value ? Number(event.target.value) : undefined,
                    })
                  }
                />
              </Field>
              <Field label="عدد المحاولات" hint="اتركه فارغاً للافتراض">
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={config.attemptLimit ?? ''}
                  placeholder="الافتراضي"
                  onChange={(event) =>
                    patch({ attemptLimit: event.target.value ? Number(event.target.value) : undefined })
                  }
                />
              </Field>
              <Field label="رموز المهارات" hint="اختياري — سطر لكل رمز">
                <Textarea
                  rows={2}
                  value={config.skillCodes.join('\n')}
                  onChange={(event) =>
                    patch({
                      skillCodes: event.target.value
                        .split('\n')
                        .map((code) => code.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </Field>
            </div>
          </details>
        </TabsContent>
        <TabsContent value="preview" className="mt-3">
          <ActivityPreview definition={definition} />
        </TabsContent>
      </Tabs>

      {errors.length > 0 ? (
        <ul className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" aria-live="polite">
          {errors.map((error) => (
            <li key={error}>• {error}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
