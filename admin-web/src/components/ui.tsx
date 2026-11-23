import { useRef, useState, type ComponentProps, type DragEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, GripVertical, UploadCloud } from 'lucide-react';
import { cn } from 'cn';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge as ShadcnBadge } from '@/components/ui/badge';
import { Button as ShadcnButton } from '@/components/ui/button';
import {
  Card as ShadcnCard,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input as ShadcnInput } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea as ShadcnTextarea } from '@/components/ui/textarea';

export const Button = ShadcnButton;
export const Input = ShadcnInput;
export const Textarea = ShadcnTextarea;

/** Reusable native select: allows an empty "all" value without Radix sentinels. */
export function NativeSelect({
  className,
  children,
  ...props
}: ComponentProps<'select'>) {
  return (
    <select
      data-slot="select-native"
      className={
        'h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm ' +
        'outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 ' +
        'disabled:cursor-not-allowed disabled:opacity-50' +
        (className ? ` ${className}` : '')
      }
      {...props}
    >
      {children}
    </select>
  );
}

/** Reusable segmented toggle for mutually exclusive choices. */
export function SegmentedToggle<T extends string>({
  value,
  onChange,
  options,
  label,
  disabled = false,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex w-full gap-1 rounded-lg border border-input bg-muted/40 p-1"
    >
      {options.map((option) => (
        <ShadcnButton
          key={option.value}
          type="button"
          size="default"
          variant={option.value === value ? 'default' : 'ghost'}
          aria-pressed={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className="min-w-0 flex-1"
        >
          {option.label}
        </ShadcnButton>
      ))}
    </div>
  );
}

type DropTarget = { index: number; after: boolean };

/** Reusable vertical drag-to-reorder list built on shadcn primitives and Tailwind utilities. */
export function SortableList<T>({
  items,
  getKey,
  onReorder,
  renderItem,
  label,
  disabled = false,
  itemClassName,
}: {
  items: T[];
  getKey: (item: T) => string;
  onReorder: (nextItems: T[]) => void | Promise<void>;
  renderItem: (item: T, index: number, handle: ReactNode) => ReactNode;
  label: string;
  disabled?: boolean;
  itemClassName?: string;
}) {
  const [draggedKey, setDraggedKey] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const reset = () => {
    setDraggedKey(null);
    setDropTarget(null);
  };

  const commitMove = (from: number, targetIndex: number) => {
    if (from < 0 || from >= items.length || targetIndex < 0 || targetIndex > items.length) return;
    const nextItems = [...items];
    const [moved] = nextItems.splice(from, 1);
    const insertAt = targetIndex > from ? targetIndex - 1 : targetIndex;
    if (insertAt === from) return;
    nextItems.splice(insertAt, 0, moved);
    void onReorder(nextItems);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, index: number) => {
    if (disabled || !draggedKey) return;
    event.stopPropagation();
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    setDropTarget((current) =>
      current?.index === index && current.after === after ? current : { index, after },
    );
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, index: number) => {
    event.stopPropagation();
    event.preventDefault();
    if (disabled) {
      reset();
      return;
    }
    const key = event.dataTransfer.getData('text/plain') || draggedKey;
    const from = items.findIndex((item) => getKey(item) === key);
    const rect = event.currentTarget.getBoundingClientRect();
    const targetIndex = index + (event.clientY > rect.top + rect.height / 2 ? 1 : 0);
    reset();
    commitMove(from, targetIndex);
  };

  return (
    <div role="list" aria-label={label} className="flex flex-col">
      {items.map((item, index) => {
        const key = getKey(item);
        const handle = (
          <ShadcnButton
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={disabled}
            aria-label={`اسحب العنصر ${index + 1} في ${label} للترتيب أو استخدم الأسهم`}
            title={disabled ? undefined : 'اسحب للترتيب · الأسهم للوحة المفاتيح'}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault();
              event.stopPropagation();
              commitMove(index, index + (event.key === 'ArrowUp' ? -1 : 1));
            }}
            className="cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing"
          >
            <GripVertical />
          </ShadcnButton>
        );
        return (
          <div
            key={key}
            role="listitem"
            draggable={!disabled}
            onDragStart={(event) => {
              if (disabled) return;
              event.stopPropagation();
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', key);
              setDraggedKey(key);
            }}
            onDragOver={(event) => handleDragOver(event, index)}
            onDrop={(event) => handleDrop(event, index)}
            onDragEnd={(event) => {
              event.stopPropagation();
              reset();
            }}
            className={cn(
              'relative',
              itemClassName,
              draggedKey === key && 'opacity-50',
              dropTarget?.index === index &&
                !dropTarget.after &&
                'before:absolute before:-top-1 before:inset-x-0 before:h-0.5 before:rounded-full before:bg-primary',
              dropTarget?.index === index &&
                dropTarget.after &&
                'after:absolute after:-bottom-1 after:inset-x-0 after:h-0.5 after:rounded-full after:bg-primary',
            )}
          >
            {renderItem(item, index, handle)}
          </div>
        );
      })}
    </div>
  );
}

/** Reusable drag-and-drop file picker built with shadcn Button and Tailwind utilities. */
export function FileDropzone({
  value,
  onChange,
  label,
  hint,
  accept = 'video/*',
  disabled = false,
}: {
  value: File | null;
  onChange: (file: File | null) => void;
  label: string;
  hint?: string;
  accept?: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        const file = event.dataTransfer.files[0];
        if (file) onChange(file);
      }}
      className={cn(
        'w-full min-w-0 rounded-lg border border-dashed p-3 transition-colors',
        dragging ? 'border-primary bg-primary/5' : 'border-input bg-muted/20',
        disabled && 'opacity-60',
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onChange(file);
          event.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <UploadCloud className="size-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{value ? value.name : label}</p>
            <p className="text-xs text-muted-foreground">
              {value
                ? `${(value.size / 1024 / 1024).toFixed(1)} ميجابايت`
                : (hint ?? 'اسحب الملف هنا أو اختره من جهازك')}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <ShadcnButton
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            اختيار ملف
          </ShadcnButton>
          {value && (
            <ShadcnButton
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onChange(null)}
            >
              إزالة
            </ShadcnButton>
          )}
        </div>
      </div>
    </div>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ShadcnCard>
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          {subtitle && <CardDescription>{subtitle}</CardDescription>}
        </div>
        {actions && <CardAction className="flex flex-wrap items-center gap-2">{actions}</CardAction>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </ShadcnCard>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <Label className="mb-3 flex flex-col items-start gap-1.5 text-start">
      <span>{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </Label>
  );
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className={wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}
        aria-describedby={undefined}
      >
        <DialogHeader className="shrink-0 border-b px-5 py-4 sm:px-6">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
          {children}
        </div>
        {footer && (
          <DialogFooter className="m-0 shrink-0 rounded-none border-0 border-t bg-muted/30 px-5 py-3 sm:px-6">
            {footer}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <Alert variant="destructive" className="mb-4">
      <AlertDescription>{error}</AlertDescription>
    </Alert>
  );
}

export function SuccessBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert className="mb-4 border-primary/30 bg-primary/5 text-primary">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

const BADGE_VARIANTS = {
  neutral: 'outline',
  success: 'default',
  info: 'secondary',
  warning: 'outline',
  danger: 'destructive',
} as const;

export function Badge({ tone = 'neutral', children }: { tone?: string; children: ReactNode }) {
  const variant = BADGE_VARIANTS[tone as keyof typeof BADGE_VARIANTS] ?? 'outline';
  return <ShadcnBadge variant={variant}>{children}</ShadcnBadge>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/** Compact RTL pagination bar for server-paged tables and modals. */
export function Pagination({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
}) {
  if (total === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
      <span className="text-xs text-muted-foreground">
        {total} عنصر · صفحة {page} من {totalPages}
      </span>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <NativeSelect
            aria-label="عدد الصفوف في الصفحة"
            className="h-7 w-auto text-xs"
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
          >
            {[10, 20, 50, 100].map((size) => (
              <option key={size} value={size}>{size} / صفحة</option>
            ))}
          </NativeSelect>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="الصفحة السابقة"
        >
          <ChevronRight />
          السابق
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="الصفحة التالية"
        >
          التالي
          <ChevronLeft />
        </Button>
      </div>
    </div>
  );
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'حدث خطأ غير متوقع';
}

export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
