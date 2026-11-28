import {
  AlignLeft,
  ArrowDownUp,
  CircleCheckBig,
  Grid3x3,
  Link2,
  ListChecks,
  MessageCircleQuestion,
  Search,
  ToggleRight,
  Vote,
  type LucideIcon,
} from 'lucide-react';
import type { ActivityKind } from '@alif/activities';
import { cn } from 'cn';

type TypeOption = { kind: ActivityKind; label: string; description: string; icon: LucideIcon };

const GROUPS: Array<{ title: string; options: TypeOption[] }> = [
  {
    title: 'أسئلة الاختيار',
    options: [
      { kind: 'SINGLE_CHOICE', label: 'اختيار واحد', description: 'إجابة صحيحة واحدة', icon: CircleCheckBig },
      { kind: 'MULTIPLE_CHOICE', label: 'اختيار متعدد', description: 'أكثر من إجابة صحيحة', icon: ListChecks },
      { kind: 'TRUE_FALSE', label: 'صح / خطأ', description: 'سؤال سريع بإجابتين', icon: ToggleRight },
      { kind: 'POLL', label: 'استطلاع رأي', description: 'جمع آراء بدون تصحيح', icon: Vote },
    ],
  },
  {
    title: 'أنشطة تفاعلية',
    options: [
      { kind: 'CROSSWORD', label: 'الكلمات المتقاطعة', description: 'كلمات وتلميحات مع شبكة تلقائية', icon: Grid3x3 },
      { kind: 'WORD_SEARCH', label: 'البحث عن الكلمات', description: 'شبكة تُنشأ من الكلمات', icon: Search },
      { kind: 'MATCHING', label: 'المطابقة', description: 'أزواج مع خلط للمتعلم', icon: Link2 },
      { kind: 'ORDERING', label: 'الترتيب', description: 'رتّب العناصر بالسحب', icon: ArrowDownUp },
      { kind: 'FILL_IN_THE_BLANKS', label: 'املأ الفراغات', description: 'حوّل كلمات النص إلى فراغات', icon: AlignLeft },
    ],
  },
  {
    title: 'إجابة حرة',
    options: [
      { kind: 'OPEN', label: 'سؤال مفتوح', description: 'إجابة نصية مع إرشادات', icon: MessageCircleQuestion },
    ],
  },
];

export function ActivityTypePicker({
  value,
  onChange,
}: {
  value: ActivityKind;
  onChange: (kind: ActivityKind) => void;
}) {
  return (
    <div className="space-y-3">
      {GROUPS.map((group) => (
        <div key={group.title}>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">{group.title}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {group.options.map((option) => {
              const selected = option.kind === value;
              const Icon = option.icon;
              return (
                <button
                  key={option.kind}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChange(option.kind)}
                  className={cn(
                    'flex items-start gap-2 rounded-lg border p-2.5 text-start transition-colors',
                    'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
                    selected
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                      : 'border-border bg-card hover:border-primary/50 hover:bg-accent/40',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-md',
                      selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="block text-xs text-muted-foreground">{option.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
