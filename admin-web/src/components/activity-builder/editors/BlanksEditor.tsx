import { useRef, useState } from 'react';
import { blankPassage, type ActivityConfig, type FillBlank } from '@alif/activities';
import { Trash2, WandSparkles } from 'lucide-react';
import { Button, Input, Textarea } from '../../ui';
import type { ActivityDefinition } from '../definition';

export function BlanksEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const [text, setText] = useState(() =>
    definition.config.kind === 'FILL_IN_THE_BLANKS' ? (definition.config.text ?? '') : '',
  );
  const [blanks, setBlanks] = useState<FillBlank[]>(() =>
    definition.answerSpec.kind === 'FILL_IN_THE_BLANKS' ? definition.answerSpec.blanks : [],
  );
  const [notice, setNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const counter = useRef(blanks.length + 1);

  function commit(nextText: string, nextBlanks: FillBlank[]) {
    setText(nextText);
    setBlanks(nextBlanks);
    onChange({
      config: {
        ...definition.config,
        kind: 'FILL_IN_THE_BLANKS',
        text: nextText,
        blankIds: nextBlanks.map((blank) => blank.id),
      } as ActivityConfig,
      answerSpec: { kind: 'FILL_IN_THE_BLANKS', blanks: nextBlanks },
    });
  }

  function turnSelectionIntoBlank() {
    const field = textareaRef.current;
    if (!field || field.selectionEnd <= field.selectionStart) {
      setNotice('حدد كلمة أو عبارة من النص أولاً');
      return;
    }
    const selected = text.slice(field.selectionStart, field.selectionEnd).trim();
    if (!selected) {
      setNotice('اختر نصاً غير فارغ');
      return;
    }
    let id = `b${counter.current}`;
    counter.current += 1;
    while (blanks.some((blank) => blank.id === id)) {
      id = `b${counter.current}`;
      counter.current += 1;
    }
    const nextText = `${text.slice(0, field.selectionStart)}{{${id}}}${text.slice(field.selectionEnd)}`;
    commit(nextText, [...blanks, { id, acceptedAnswers: [selected] }]);
    setNotice(null);
  }

  const passage = blankPassage({
    ...(definition.config as Extract<ActivityConfig, { kind: 'FILL_IN_THE_BLANKS' }>),
    text,
    blankIds: blanks.map((blank) => blank.id),
  });

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium">النص والفراغات</p>
        <p className="text-xs text-muted-foreground">
          اكتب الجملة أو الفقرة، ثم حدد كلمة منها واضغط «تحويل التحديد إلى فراغ».
        </p>
      </div>
      <Textarea
        ref={textareaRef}
        rows={5}
        value={text}
        placeholder="اكتب النص هنا..."
        aria-label="نص السؤال"
        onChange={(event) => commit(event.target.value, blanks)}
      />
      <Button type="button" size="sm" variant="outline" onClick={turnSelectionIntoBlank}>
        <WandSparkles /> تحويل التحديد إلى فراغ
      </Button>
      {notice ? <p className="text-xs text-destructive">{notice}</p> : null}
      {passage ? (
        <div className="rounded-lg border bg-muted/30 p-3 text-sm leading-7" dir="rtl">
          {passage}
        </div>
      ) : null}
      <div className="space-y-2">
        <p className="text-sm font-medium">الإجابات المقبولة</p>
        {blanks.map((blank, index) => (
          <div key={blank.id} className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-xs text-muted-foreground">فراغ {index + 1}</span>
            <Input
              value={blank.acceptedAnswers.join('، ')}
              aria-label={`الإجابات المقبولة للفراغ ${index + 1}`}
              placeholder="إجابة، إجابة بديلة"
              onChange={(event) => {
                const acceptedAnswers = event.target.value
                  .split(/[،,]/u)
                  .map((answer) => answer.trim())
                  .filter(Boolean);
                commit(
                  text,
                  blanks.map((item) => (item.id === blank.id ? { ...item, acceptedAnswers } : item)),
                );
              }}
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`حذف الفراغ ${index + 1}`}
              onClick={() => {
                const nextText = text.replace(new RegExp(`\\{\\{${blank.id}\\}\\}`, 'g'), '');
                commit(
                  nextText,
                  blanks.filter((item) => item.id !== blank.id),
                );
              }}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
