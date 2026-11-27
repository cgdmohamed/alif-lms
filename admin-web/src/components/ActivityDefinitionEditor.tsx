import { useEffect, useState } from 'react';
import {
  ACTIVITY_KINDS,
  ACTIVITY_SCHEMA_DESCRIPTORS,
  NORMALIZATION_PRESETS,
  emptyActivityDefinition,
  type ActivityAnswerSpec,
  type ActivityConfig,
  type ActivityKind,
  type GridDirection,
  type NormalizationPreset,
} from '@alif/activities';
import { api } from '../api/client';
import { Button, Field, Modal, NativeSelect, Textarea, errorText } from './ui';

type Definition = { config: ActivityConfig; answerSpec: ActivityAnswerSpec };

const KIND_LABELS: Record<ActivityKind, string> = {
  SINGLE_CHOICE: 'اختيار واحد',
  MULTIPLE_CHOICE: 'اختيار متعدد',
  TRUE_FALSE: 'صح / خطأ',
  CROSSWORD: 'الكلمات المتقاطعة',
  WORD_SEARCH: 'البحث عن الكلمات',
  MATCHING: 'المطابقة',
  ORDERING: 'الترتيب',
  FILL_IN_THE_BLANKS: 'املأ الفراغات',
  POLL: 'استطلاع رأي',
  OPEN: 'سؤال مفتوح',
};

const lines = (value: string): string[] =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
const asText = (values: string[]): string => values.join('\n');

/** Keeps the private spec aligned with public option/item edits. */
function withConfig(definition: Definition, config: ActivityConfig): Definition {
  const answerSpec = { ...definition.answerSpec };
  if (
    (config.kind === 'SINGLE_CHOICE' ||
      config.kind === 'MULTIPLE_CHOICE' ||
      config.kind === 'POLL') &&
    (answerSpec.kind === config.kind || config.kind === 'POLL')
  ) {
    if (config.kind === 'POLL' && answerSpec.kind === 'POLL') {
      return { config, answerSpec: { kind: 'POLL', options: config.options } };
    }
    if (config.kind === 'SINGLE_CHOICE' && answerSpec.kind === 'SINGLE_CHOICE') {
      return {
        config,
        answerSpec: {
          ...answerSpec,
          options: config.options,
          correctIndex: Math.min(answerSpec.correctIndex, config.options.length - 1),
        },
      };
    }
    if (config.kind === 'MULTIPLE_CHOICE' && answerSpec.kind === 'MULTIPLE_CHOICE') {
      return {
        config,
        answerSpec: {
          ...answerSpec,
          options: config.options,
          correctIndexes: answerSpec.correctIndexes.filter(
            (index) => index < config.options.length,
          ),
        },
      };
    }
  }
  if (config.kind === 'ORDERING' && answerSpec.kind === 'ORDERING') {
    return { config, answerSpec: { kind: 'ORDERING', correctOrderIds: config.items } };
  }
  if (config.kind === 'FILL_IN_THE_BLANKS' && answerSpec.kind === 'FILL_IN_THE_BLANKS') {
    return {
      config,
      answerSpec: {
        kind: 'FILL_IN_THE_BLANKS',
        blanks: config.blankIds.map((id) => ({
          id,
          acceptedAnswers:
            answerSpec.blanks.find((blank) => blank.id === id)?.acceptedAnswers ?? ['إجابة'],
        })),
      },
    };
  }
  if (config.kind === 'MATCHING' && answerSpec.kind === 'MATCHING') {
    const pairs: Record<string, string> = {};
    for (const left of config.left) pairs[left] = answerSpec.correctPairs[left] ?? config.right[0];
    return { config, answerSpec: { kind: 'MATCHING', correctPairs: pairs } };
  }
  return { config, answerSpec };
}

export function ActivityDefinitionEditor({
  lessonId,
  lessonTitle,
  onClose,
  onSaved,
}: {
  lessonId: string;
  lessonTitle: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<ActivityKind>('SINGLE_CHOICE');
  const [definition, setDefinition] = useState<Definition>(() =>
    emptyActivityDefinition('SINGLE_CHOICE'),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api<Definition>(`/activities/lessons/${lessonId}/definition`)
      .then((saved) => {
        if (!active) return;
        setDefinition(saved);
        setKind(saved.config.kind);
        setError(null);
      })
      .catch(() => {
        if (active) setDefinition(emptyActivityDefinition(kind));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // Kind changes are handled locally by chooseKind; only the lesson identity reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  function chooseKind(next: ActivityKind) {
    setKind(next);
    setDefinition(emptyActivityDefinition(next));
    setError(null);
  }

  function patchConfig(patch: Partial<ActivityConfig>) {
    setDefinition((current) =>
      withConfig(current, { ...current.config, ...patch } as ActivityConfig),
    );
  }

  function patchSpec(patch: Partial<ActivityAnswerSpec>) {
    setDefinition((current) => ({
      config: current.config,
      answerSpec: { ...current.answerSpec, ...patch } as ActivityAnswerSpec,
    }));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/activities/lessons/${lessonId}/definition`, {
        method: 'PUT',
        body: definition,
      });
      onSaved();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const config = definition.config;
  const spec = definition.answerSpec;
  const baseFields = (
    <>
      <Field label="نوع النشاط">
        <NativeSelect value={kind} onChange={(event) => chooseKind(event.target.value as ActivityKind)}>
          {ACTIVITY_KINDS.map((item) => (
            <option key={item} value={item}>
              {KIND_LABELS[item]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field
        label="مهارات مرتبطة (اختياري)"
        hint="سطر لكل رمز مهارة؛ تُحفظ مع التعريف ولا تُعرض للمتعلم"
      >
        <Textarea
          rows={2}
          value={asText(config.skillCodes)}
          onChange={(event) => patchConfig({ skillCodes: lines(event.target.value) })}
        />
      </Field>
      <Field label="طريقة المشاركة">
        <NativeSelect
          value={config.participantMode}
          onChange={(event) =>
            patchConfig({ participantMode: event.target.value as 'INDIVIDUAL' | 'GROUP' })
          }
        >
          <option value="INDIVIDUAL">فردي</option>
          <option value="GROUP">مجموعات</option>
        </NativeSelect>
      </Field>
      <Field label="تطبيع النص">
        <NativeSelect
          value={
            config.normalization?.foldAlef ? 'ACADEMIC_ARABIC' : 'STRICT'
          }
          onChange={(event) => {
            const preset = event.target.value as NormalizationPreset | 'NONE';
            patchConfig({
              normalization:
                preset === 'NONE' ? undefined : NORMALIZATION_PRESETS[preset],
            });
          }}
        >
          <option value="STRICT">افتراضي (مسافات فقط)</option>
          <option value="ACADEMIC_ARABIC">تسامح أكاديمي مع العربية</option>
          <option value="NONE">بدون تطبيع</option>
        </NativeSelect>
      </Field>
    </>
  );

  let kindFields = null;
  if (config.kind === 'SINGLE_CHOICE' || config.kind === 'MULTIPLE_CHOICE' || config.kind === 'POLL') {
    const options = config.options;
    kindFields = (
      <>
        <Field label="الخيارات" hint="سطر لكل خيار">
          <Textarea
            rows={4}
            value={asText(options)}
            onChange={(event) => patchConfig({ options: lines(event.target.value) })}
          />
        </Field>
        {spec.kind === 'SINGLE_CHOICE' && (
          <Field label="الإجابة الصحيحة">
            <NativeSelect
              value={spec.correctIndex}
              onChange={(event) => patchSpec({ correctIndex: Number(event.target.value) })}
            >
              {options.map((option, index) => (
                <option key={index} value={index}>
                  {option || `الخيار ${index + 1}`}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {spec.kind === 'MULTIPLE_CHOICE' && (
          <Field label="الإجابات الصحيحة" hint="اختر خياراً واحداً على الأقل">
            <div className="flex flex-wrap gap-3">
              {options.map((option, index) => (
                <label key={index} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={spec.correctIndexes.includes(index)}
                    onChange={(event) =>
                      patchSpec({
                        correctIndexes: event.target.checked
                          ? [...spec.correctIndexes, index]
                          : spec.correctIndexes.filter((value) => value !== index),
                      })
                    }
                  />
                  {option || `الخيار ${index + 1}`}
                </label>
              ))}
            </div>
          </Field>
        )}
      </>
    );
  } else if (config.kind === 'TRUE_FALSE') {
    kindFields = (
      <Field label="الإجابة الصحيحة">
        <NativeSelect
          value={spec.kind === 'TRUE_FALSE' && spec.correctValue ? 'true' : 'false'}
          onChange={(event) => patchSpec({ correctValue: event.target.value === 'true' })}
        >
          <option value="true">صح</option>
          <option value="false">خطأ</option>
        </NativeSelect>
      </Field>
    );
  } else if (config.kind === 'CROSSWORD' || config.kind === 'WORD_SEARCH') {
    const gridText = config.grid.map((row) => row.join(',')).join('\n');
    const setGrid = (value: string) =>
      patchConfig({
        grid: lines(value).map((row) =>
          row
            .split(',')
            .map((cell) => cell.trim().charAt(0))
            .filter(Boolean),
        ),
      });
    kindFields = (
      <>
        <Field label="الشبكة" hint="سطر لكل صف، والخلايا مفصولة بفواصل (حرف لكل خلية)">
          <Textarea rows={5} value={gridText} onChange={(event) => setGrid(event.target.value)} />
        </Field>
        {config.kind === 'CROSSWORD' && spec.kind === 'CROSSWORD' && (
          <>
            <Field label="التلميحات" hint="الصيغة: المعرّف | التلميح | الطول">
              <Textarea
                rows={3}
                value={asText(
                  config.clues.map((clue) => `${clue.id} | ${clue.clue} | ${clue.length}`),
                )}
                onChange={(event) =>
                  patchConfig({
                    clues: lines(event.target.value).map((line) => {
                      const [id = '', clue = '', length = '0'] = line
                        .split('|')
                        .map((part) => part.trim());
                      return { id, clue, length: Number(length) };
                    }),
                  })
                }
              />
            </Field>
            <Field
              label="مواضع الإجابات"
              hint="الصيغة: المعرّف | الإجابة | الصف | العمود | الاتجاه (ACROSS/DOWN/DIAGONAL_DOWN/DIAGONAL_UP)"
            >
              <Textarea
                rows={3}
                value={asText(
                  spec.entries.map(
                    (entry) =>
                      `${entry.id} | ${entry.answer} | ${entry.start.row} | ${entry.start.col} | ${entry.direction}`,
                  ),
                )}
                onChange={(event) =>
                  patchSpec({
                    entries: lines(event.target.value).map((line) => {
                      const [id = '', answer = '', row = '0', col = '0', direction = 'ACROSS'] =
                        line.split('|').map((part) => part.trim());
                      return {
                        id,
                        answer,
                        start: { row: Number(row), col: Number(col) },
                        direction: direction as GridDirection,
                      };
                    }),
                  })
                }
              />
            </Field>
          </>
        )}
        {config.kind === 'WORD_SEARCH' && spec.kind === 'WORD_SEARCH' && (
          <>
            <Field label="الكلمات المطلوبة" hint="الصيغة: المعرّف | الكلمة">
              <Textarea
                rows={3}
                value={asText(config.targets.map((target) => `${target.id} | ${target.label}`))}
                onChange={(event) =>
                  patchConfig({
                    targets: lines(event.target.value).map((line) => {
                      const [id = '', label = ''] = line.split('|').map((part) => part.trim());
                      return { id, label };
                    }),
                  })
                }
              />
            </Field>
            <Field
              label="مواضع الكلمات"
              hint="الصيغة: المعرّف | الكلمة | الصف | العمود | الاتجاه"
            >
              <Textarea
                rows={3}
                value={asText(
                  spec.words.map(
                    (word) =>
                      `${word.id} | ${word.value} | ${word.start.row} | ${word.start.col} | ${word.direction}`,
                  ),
                )}
                onChange={(event) =>
                  patchSpec({
                    words: lines(event.target.value).map((line) => {
                      const [id = '', value = '', row = '0', col = '0', direction = 'ACROSS'] =
                        line.split('|').map((part) => part.trim());
                      return {
                        id,
                        value,
                        start: { row: Number(row), col: Number(col) },
                        direction: direction as GridDirection,
                      };
                    }),
                  })
                }
              />
            </Field>
          </>
        )}
      </>
    );
  } else if (config.kind === 'MATCHING' && spec.kind === 'MATCHING') {
    kindFields = (
      <>
        <Field label="العناصر اليمنى واليسرى" hint="سطر لكل عنصر في كل عمود">
          <div className="grid grid-cols-2 gap-2">
            <Textarea
              rows={4}
              value={asText(config.left)}
              onChange={(event) => patchConfig({ left: lines(event.target.value) })}
            />
            <Textarea
              rows={4}
              value={asText(config.right)}
              onChange={(event) => patchConfig({ right: lines(event.target.value) })}
            />
          </div>
        </Field>
        <Field label="الأزواج الصحيحة" hint="الصيغة: عنصر من اليسار | عنصر من اليمين">
          <Textarea
            rows={4}
            value={asText(
              Object.entries(spec.correctPairs).map(([left, right]) => `${left} | ${right}`),
            )}
            onChange={(event) => {
              const pairs: Record<string, string> = {};
              for (const line of lines(event.target.value)) {
                const [left, right] = line.split('|').map((part) => part.trim());
                if (left) pairs[left] = right ?? '';
              }
              patchSpec({ correctPairs: pairs });
            }}
          />
        </Field>
      </>
    );
  } else if (config.kind === 'ORDERING') {
    kindFields = (
      <Field label="العناصر بترتيبها الصحيح" hint="سطر لكل عنصر">
        <Textarea
          rows={4}
          value={asText(config.items)}
          onChange={(event) => patchConfig({ items: lines(event.target.value) })}
        />
      </Field>
    );
  } else if (config.kind === 'FILL_IN_THE_BLANKS' && spec.kind === 'FILL_IN_THE_BLANKS') {
    kindFields = (
      <Field label="الفراغات والإجابات المقبولة" hint="الصيغة: المعرّف | إجابة، إجابة بديلة">
        <Textarea
          rows={4}
          value={asText(
            spec.blanks.map((blank) => `${blank.id} | ${blank.acceptedAnswers.join(', ')}`),
          )}
          onChange={(event) => {
            const blankIds: string[] = [];
            const blanks = lines(event.target.value).map((line) => {
              const [id = '', answers = ''] = line.split('|');
              blankIds.push(id.trim());
              return {
                id: id.trim(),
                acceptedAnswers: answers
                  .split(',')
                  .map((answer) => answer.trim())
                  .filter(Boolean),
              };
            });
            setDefinition({
              config: { ...config, blankIds },
              answerSpec: { kind: 'FILL_IN_THE_BLANKS', blanks },
            });
          }}
        />
      </Field>
    );
  } else if (config.kind === 'OPEN' && spec.kind === 'OPEN') {
    kindFields = (
      <Field label="إرشادات للطالب">
        <Textarea
          rows={4}
          value={spec.guidance ?? ''}
          onChange={(event) => patchSpec({ guidance: event.target.value })}
        />
      </Field>
    );
  }

  return (
    <Modal
      title={`تعرّف نشاط: ${lessonTitle}`}
      onClose={onClose}
      wide
      footer={
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button type="button" disabled={busy || loading} onClick={() => void save()}>
            {busy ? 'جارٍ الحفظ...' : 'حفظ التعريف'}
          </Button>
        </div>
      }
    >
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      <div className="form-grid">
        {baseFields}
        {kindFields}
        <p className="text-xs text-muted-foreground">
          الوصف المتاح للمتعلم: {ACTIVITY_SCHEMA_DESCRIPTORS[config.kind].editor}
        </p>
      </div>
    </Modal>
  );
}
