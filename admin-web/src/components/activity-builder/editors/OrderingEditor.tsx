import { useState } from 'react';
import type { ActivityConfig } from '@alif/activities';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Input, SortableList } from '../../ui';
import type { ActivityDefinition } from '../definition';

type OrderItem = { id: string; text: string };
const nextId = () => `o${Math.random().toString(36).slice(2, 9)}`;

export function OrderingEditor({
  definition,
  onChange,
}: {
  definition: ActivityDefinition;
  onChange: (definition: ActivityDefinition) => void;
}) {
  const [items, setItems] = useState<OrderItem[]>(() => {
    if (definition.config.kind === 'ORDERING') {
      return definition.config.items.map((text) => ({ id: nextId(), text }));
    }
    return [
      { id: nextId(), text: '' },
      { id: nextId(), text: '' },
    ];
  });

  function update(next: OrderItem[]) {
    setItems(next);
    const values = next.map((item) => item.text);
    onChange({
      config: { ...definition.config, kind: 'ORDERING', items: values } as ActivityConfig,
      answerSpec: { kind: 'ORDERING', correctOrderIds: [...values] },
    });
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium">الترتيب الصحيح</p>
        <p className="text-xs text-muted-foreground">
          اسحب المقبض لترتيب العناصر — الترتيب المعروض هنا هو الإجابة الصحيحة.
        </p>
      </div>
      <SortableList
        items={items}
        getKey={(item) => item.id}
        onReorder={update}
        label="ترتيب العناصر"
        itemClassName="mb-2"
        renderItem={(item, index, handle) => (
          <div className="flex items-center gap-2 rounded-lg border bg-muted/20 p-2">
            {handle}
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">
              {index + 1}
            </span>
            <Input
              value={item.text}
              placeholder={`العنصر ${index + 1}`}
              aria-label={`العنصر رقم ${index + 1}`}
              onChange={(event) =>
                update(items.map((current) => (current.id === item.id ? { ...current, text: event.target.value } : current)))
              }
            />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`حذف العنصر ${index + 1}`}
              disabled={items.length <= 2}
              onClick={() => update(items.filter((current) => current.id !== item.id))}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => update([...items, { id: nextId(), text: '' }])}
      >
        <Plus /> عنصر جديد
      </Button>
    </div>
  );
}
