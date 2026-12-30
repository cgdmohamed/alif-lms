import {
  cloneElement,
  createContext,
  Fragment,
  isValidElement,
  useId,
  useEffect,
  useContext,
  useRef,
  useState,
  type ComponentProps,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, GripVertical, Inbox, MoreHorizontal, Plus, Search, UploadCloud, X } from 'lucide-react';
import { DropdownMenu, Popover } from 'radix-ui';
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ConfirmDialog } from './ConfirmDialog';

export { Tabs, TabsList, TabsTrigger, TabsContent };
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';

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
      className={cn(
        'h-10 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm transition-[border-color,box-shadow] duration-[120ms]',
        'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground',
        className,
      )}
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
  'aria-labelledby': labelledBy,
}: {
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string }>;
  label?: string;
  disabled?: boolean;
  'aria-labelledby'?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      aria-labelledby={labelledBy}
      className="segmented-control"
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
          className="min-w-0 flex-1 whitespace-normal leading-normal"
        >
          {option.label}
        </ShadcnButton>
      ))}
    </div>
  );
}

/** Reusable native radio group for a small set of mutually exclusive choices. */
export function RadioGroup<T extends string>({
  name,
  value,
  onValueChange,
  options,
  label,
  title,
  disabled = false,
  cards = false,
  'aria-labelledby': labelledBy,
}: {
  name: string;
  value: T;
  onValueChange: (value: T) => void;
  options: Array<{ value: T; label: string; description?: string }>;
  label?: string;
  title?: string;
  disabled?: boolean;
  cards?: boolean;
  'aria-labelledby'?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} aria-labelledby={labelledBy} title={title} className={cards ? 'grid w-full min-w-0 gap-3 sm:grid-cols-2' : 'flex flex-wrap items-center gap-x-5 gap-y-2'}>
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            'flex min-w-0 items-start gap-3 text-sm',
            cards && 'rounded-lg border border-input bg-card p-4 transition-colors has-[:checked]:border-primary has-[:checked]:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
            disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={disabled}
            onChange={() => onValueChange(option.value)}
            className="mt-0.5 size-4 shrink-0 accent-primary"
          />
          <span className="min-w-0">
            <span className="block font-medium">{option.label}</span>
            {option.description && <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{option.description}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

export type SearchableSelectOption<T extends string> = {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
};

/** Generic searchable single-select built on Radix Popover; callers supply all domain data. */
export function SearchableSelect<T extends string>({
  options,
  value,
  onValueChange,
  placeholder = 'اختر...',
  searchPlaceholder = 'ابحث...',
  emptyMessage = 'لا توجد نتائج',
  clearLabel = 'مسح الاختيار',
  label,
  disabled = false,
  required = false,
  clearable = false,
  onCreate,
  className,
  id,
  error,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: {
  options: Array<SearchableSelectOption<T>>;
  value: T | '';
  onValueChange: (value: T | '') => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  clearLabel?: string;
  label?: string;
  disabled?: boolean;
  required?: boolean;
  clearable?: boolean;
  /** Enables a single search field to both choose an option and create a new one. */
  onCreate?: (label: string) => Promise<T | ''>;
  className?: string;
  id?: string;
  error?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: ComponentProps<'button'>['aria-invalid'];
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeValue, setActiveValue] = useState<T | null>(null);
  const [activeIsCreate, setActiveIsCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const errorId = `${listId}-error`;

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();
  const filtered = normalizedQuery
    ? options.filter(
        (option) =>
          option.label.toLowerCase().includes(normalizedQuery) ||
          option.hint?.toLowerCase().includes(normalizedQuery),
      )
    : options;
  const selectable = filtered.filter((option) => !option.disabled);
  const showCreate = Boolean(
    onCreate && trimmedQuery && !options.some((option) => option.label.trim().toLowerCase() === normalizedQuery),
  );
  const itemCount = selectable.length + (showCreate ? 1 : 0);
  const activeIndex = activeIsCreate
    ? selectable.length
    : activeValue
      ? Math.max(selectable.findIndex((option) => option.value === activeValue), 0)
      : 0;
  const selected = options.find((option) => option.value === value);

  const choose = (option: SearchableSelectOption<T>) => {
    onValueChange(option.value);
    setActiveValue(null);
    setActiveIsCreate(false);
    setQuery('');
    setOpen(false);
  };

  const runCreate = async () => {
    if (!onCreate || !trimmedQuery || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const created = await onCreate(trimmedQuery);
      if (created) choose({ value: created, label: trimmedQuery });
    } catch (error) {
      setCreateError(errorText(error));
    } finally {
      setCreating(false);
    }
  };

  const moveActive = (step: number) => {
    if (itemCount === 0) return;
    const next = (activeIndex + step + itemCount) % itemCount;
    if (showCreate && next === selectable.length) {
      setActiveIsCreate(true);
      setActiveValue(null);
    } else {
      setActiveIsCreate(false);
      setActiveValue(selectable[next].value);
    }
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setOpen(true);
      setActiveIsCreate(event.key === 'End' && showCreate);
      setActiveValue(event.key === 'Home'
        ? selectable[0]?.value ?? null
        : showCreate ? null : selectable[selectable.length - 1]?.value ?? null);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIsCreate || (showCreate && selectable.length === 0)) {
        void runCreate();
        return;
      }
      const option = selectable.find((item) => item.value === activeValue) ?? selectable[0];
      if (option) choose(option);
    }
  };

  useEffect(() => {
    if (!open) return;
    const activeId = activeIsCreate ? `${listId}-create` : activeValue ? `${listId}-${activeValue}` : null;
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIsCreate, activeValue, listId]);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) {
          setQuery('');
          setActiveValue(null);
          setActiveIsCreate(false);
          setCreateError(null);
        }
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          disabled={disabled}
          aria-label={label}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={error ? true : ariaInvalid}
          aria-required={required || undefined}
          className={cn(
            'flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-start text-sm',
            'hover:border-primary/50',
            'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring',
            'data-[state=open]:border-primary data-[state=open]:ring-2 data-[state=open]:ring-primary/30',
            error && 'border-destructive aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-destructive',
            'disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground',
            className,
          )}
        >
          <span className={cn('min-w-0 truncate', !selected && 'text-muted-foreground')}>
            {selected?.label ?? placeholder}
          </span>
          <ChevronDown className="size-4 shrink-0 opacity-60" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={6}
          className="z-50 w-[max(16rem,var(--radix-popover-trigger-width))] max-w-[var(--radix-popover-content-available-width)] rounded-lg border bg-popover p-1 text-popover-foreground shadow-floating outline-none"
        >
          <div className="flex items-center gap-2 px-2 pb-1">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <ShadcnInput
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => setOpen(true)}
              onKeyDown={handleSearchKeyDown}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-describedby={error || createError ? errorId : undefined}
              aria-activedescendant={
                activeIsCreate
                  ? `${listId}-create`
                  : activeValue
                    ? `${listId}-${activeValue}`
                    : undefined
              }
              className="h-10 min-w-0 border-0 bg-transparent px-0 shadow-none outline-none focus-visible:border-0 focus-visible:ring-0"
            />
          </div>
          <div id={listId} role="listbox" aria-label={label} className="max-h-56 overflow-y-auto">
            {filtered.length === 0 && !showCreate ? (
              <p className="px-2 py-4 text-center text-sm text-muted-foreground">{emptyMessage}</p>
            ) : (
              filtered.map((option) => {
                const active =
                  !activeIsCreate && (activeValue ?? selectable[0]?.value) === option.value && !option.disabled;
                return (
                  <button
                    key={option.value}
                    id={`${listId}-${option.value}`}
                    type="button"
                    role="option"
                    aria-selected={option.value === value}
                    disabled={option.disabled}
                    onMouseEnter={() => {
                      if (!option.disabled) {
                        setActiveValue(option.value);
                        setActiveIsCreate(false);
                      }
                    }}
                    onClick={() => choose(option)}
                    className={cn(
                      'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 py-2 text-start text-sm',
                      'focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                      active && 'bg-accent',
                      option.disabled && 'cursor-not-allowed text-muted-foreground',
                    )}
                  >
                    <span className="min-w-0 wrap-anywhere">{option.label}</span>
                    {option.hint && (
                      <span className="min-w-0 max-w-[45%] shrink-0 text-end text-xs text-muted-foreground wrap-anywhere">
                        {option.hint}
                      </span>
                    )}
                  </button>
                );
              })
            )}
            {showCreate && (
              <button
                id={`${listId}-create`}
                type="button"
                role="option"
                aria-selected={activeIsCreate}
                disabled={creating}
                onMouseEnter={() => {
                  setActiveIsCreate(true);
                  setActiveValue(null);
                }}
                onClick={() => void runCreate()}
                className={cn(
                  'flex min-h-9 w-full items-center gap-2 rounded-md px-3 text-start text-sm',
                  'focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  activeIsCreate && 'bg-accent',
                  creating && 'cursor-not-allowed text-muted-foreground',
                )}
              >
                <Plus className="size-4 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">
                  {creating ? 'جارٍ الإضافة...' : `إضافة «${trimmedQuery}»`}
                </span>
              </button>
            )}
            {(error || createError) && (
              <p id={errorId} role="alert" className="px-3 pb-2 text-xs font-medium text-destructive">
                {error ?? createError}
              </p>
            )}
          </div>
          {clearable && value && !disabled && (
            <div className="mt-1 border-t pt-1">
              <button
                type="button"
                onClick={() => {
                  onValueChange('');
                  setQuery('');
                  setActiveValue(null);
                  setOpen(false);
                }}
                className="min-h-9 w-full rounded-md px-3 text-start text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {clearLabel}
              </button>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function ActionsMenuButton({
  items,
  label,
  variant = 'outline',
  size = 'sm',
  className,
  children,
}: {
  items: Array<{ label: string; onSelect: () => void; disabled?: boolean }>;
  label: string;
  variant?: ComponentProps<typeof ShadcnButton>['variant'];
  size?: ComponentProps<typeof ShadcnButton>['size'];
  className?: string;
  children?: ReactNode;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <ShadcnButton type="button" variant={variant} size={size} className={className}>
          {children}
          {label}
          <ChevronDown className="size-4 opacity-70" aria-hidden />
        </ShadcnButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="z-50 min-w-48 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none"
        >
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              disabled={item.disabled}
              onSelect={item.onSelect}
              className="cursor-pointer rounded-md px-2 py-1.5 text-sm outline-none focus:bg-accent data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
            >
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function ActionsMenu({
  items,
  label = 'خيارات',
}: {
  items: Array<{ label: string; onSelect: () => void; disabled?: boolean }>;
  label?: string;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <ShadcnButton type="button" variant="ghost" size="icon" aria-label={label}>
          <MoreHorizontal className="size-4" aria-hidden />
        </ShadcnButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none"
        >
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.label}
              disabled={item.disabled}
              onSelect={item.onSelect}
              className="cursor-pointer rounded-md px-2 py-1.5 text-sm outline-none focus:bg-accent data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
            >
              {item.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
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

/** Reusable cover picker: drag-and-drop upload with an image/video preview. */
export function CoverUpload({
  value,
  onChange,
  previewUrl,
  previewType = 'IMAGE',
  disabled = false,
}: {
  value: File | null;
  onChange: (file: File | null) => void;
  previewUrl?: string | null;
  previewType?: 'IMAGE' | 'VIDEO';
  disabled?: boolean;
}) {
  return (
    <div className="space-y-3">
      {previewUrl && !value && (
        previewType === 'VIDEO' ? (
          <video
            src={previewUrl}
            controls
            playsInline
            className="aspect-video w-full rounded-lg border bg-muted object-cover"
          />
        ) : (
          <img
            src={previewUrl}
            alt="غلاف الدورة"
            className="aspect-video w-full rounded-lg border bg-muted object-cover"
          />
        )
      )}
      <FileDropzone
        value={value}
        onChange={onChange}
        label="اسحب غلاف الدورة هنا أو اختر ملفاً"
        hint="صورة أو فيديو بصيغة PNG أو JPG أو WEBP أو MP4 أو WEBM"
        accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm,video/quicktime,video/ogg"
        disabled={disabled}
      />
    </div>
  );
}

/** Reusable multi-category picker: one field to choose an existing category or create a new one. */
export function CategoryPicker({
  categories,
  value,
  onChange,
  canCreate = false,
  onCreate,
  disabled = false,
}: {
  categories: Array<{ id: string; name: string }>;
  value: string[];
  onChange: (ids: string[]) => void;
  canCreate?: boolean;
  onCreate?: (name: string) => Promise<{ id: string; name: string }>;
  disabled?: boolean;
}) {
  const selected = value
    .map((id) => categories.find((category) => category.id === id))
    .filter((category): category is { id: string; name: string } => Boolean(category));

  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selected.map((category) => (
            <Badge key={category.id} tone="info" className="gap-1 pe-1">
              {category.name}
              <button
                type="button"
                aria-label={`إزالة ${category.name}`}
                disabled={disabled}
                className="rounded-full p-0.5 hover:bg-primary/10 disabled:opacity-50"
                onClick={() => onChange(value.filter((id) => id !== category.id))}
              >
                <X className="size-3" aria-hidden />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <SearchableSelect
        options={categories.map((category) => ({
          value: category.id,
          label: category.name,
          disabled: value.includes(category.id),
          hint: value.includes(category.id) ? 'مضافة' : undefined,
        }))}
        value=""
        onValueChange={(id) => {
          if (id && !value.includes(id)) onChange([...value, id]);
        }}
        placeholder="اختر أو أضف تصنيفاً"
        searchPlaceholder="ابحث أو اكتب تصنيفاً جديداً"
        emptyMessage="لا توجد تصنيفات"
        label="التصنيفات"
        disabled={disabled}
        onCreate={
          canCreate && onCreate
            ? async (name) => {
                const created = await onCreate(name);
                return created.id;
              }
            : undefined
        }
      />
    </div>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  size = 'default',
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  size?: 'default' | 'sm';
}) {
  const hasHeader = Boolean(title || subtitle || actions);
  return (
    <ShadcnCard size={size} className={className}>
      {hasHeader && (
        <CardHeader>
          <div className="min-w-0">
            {title ? <CardTitle>{title}</CardTitle> : null}
            {subtitle && <CardDescription>{subtitle}</CardDescription>}
          </div>
          {actions && <CardAction className="flex flex-wrap items-center gap-2">{actions}</CardAction>}
        </CardHeader>
      )}
      <CardContent>{children}</CardContent>
    </ShadcnCard>
  );
}

export function Field({
  label,
  children,
  hint,
  error,
  required = false,
  disabled = false,
  className,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const generatedId = useId();
  const labelId = `field-${generatedId}`;
  const hintId = `${labelId}-hint`;
  const errorId = `${labelId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const child = isValidElement(children) && children.type !== Fragment
    ? children as ReactElement<Record<string, unknown>> : null;
  const integrated = child !== null &&
    (child.type === ShadcnTextarea || child.type === 'textarea' ||
      ((child.type === ShadcnInput || child.type === 'input') &&
        !['checkbox', 'radio', 'file', 'hidden', 'range', 'search'].includes(String(child.props.type ?? 'text'))));
  const controlId = String(child?.props.id ?? `${labelId}-control`);
  const controls = child
    ? cloneElement(child, {
        ...(integrated ? { id: controlId } : {}),
        ...(integrated && !child.props.dir && ['email', 'url', 'tel', 'date', 'time', 'datetime-local', 'number'].includes(String(child.props.type))
          ? { dir: 'ltr' } : {}),
        ...(integrated ? { className: cn(
          typeof child.props.className === 'string' ? child.props.className : undefined,
          'h-auto min-h-6 rounded-none border-0 bg-transparent p-0 text-base shadow-none outline-none focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none disabled:border-0 disabled:bg-transparent aria-invalid:border-0 aria-invalid:ring-0 md:text-base',
          child.type === ShadcnTextarea || child.type === 'textarea' ? 'min-h-20' : undefined,
        ) } : {}),
        'aria-labelledby': child.props['aria-labelledby'] ?? labelId,
        'aria-describedby': [child.props['aria-describedby'], describedBy].filter(Boolean).join(' ') || undefined,
        ...(error ? { 'aria-invalid': true } : {}),
        ...(required ? { 'aria-required': true } : {}),
        ...(disabled ? { 'aria-disabled': true, disabled: true } : {}),
      } as Record<string, unknown>)
    : children;
  const caption = (
    <Label id={labelId} htmlFor={integrated ? controlId : undefined} className="text-sm font-medium leading-normal">
      {label}
      {required ? <span className="text-destructive" aria-hidden> *</span> : null}
    </Label>
  );

  return (
    <div
      role={child ? undefined : 'group'}
      aria-labelledby={child ? undefined : labelId}
      className={cn('integrated-field', className)}
      data-disabled={disabled || undefined}
    >
      {integrated ? <div className="integrated-field-control">{caption}{controls}</div> : <>{caption}{controls}</>}
      {hint && (
        <span id={hintId} data-field-hint>
          {hint}
        </span>
      )}
      {error && (
        <span id={errorId} data-field-error role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

const ModalCloseContext = createContext<(() => void) | null>(null);

/** Explicit cancel uses the same busy/unsaved guard as Escape and the close icon. */
export function ModalCancel({ children = 'إلغاء', ...props }: Omit<ComponentProps<typeof ShadcnButton>, 'onClick'>) {
  const requestClose = useContext(ModalCloseContext);
  return <ShadcnButton type="button" variant="ghost" {...props} onClick={() => requestClose?.()}>{children}</ShadcnButton>;
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide = false,
  dirty = false,
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  dirty?: boolean;
  busy?: boolean;
}) {
  const [returnFocus] = useState(() => document.activeElement);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const requestClose = () => {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);
  return (
    <ModalCloseContext.Provider value={requestClose}>
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        className={wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}
        aria-describedby={undefined}
        closeButtonDisabled={busy}
        onEscapeKeyDown={(event) => {
          if (busy || confirmDiscard) event.preventDefault();
          else if (dirty) { event.preventDefault(); requestClose(); }
        }}
        onPointerDownOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          if (returnFocus instanceof HTMLElement && returnFocus.isConnected) {
            event.preventDefault();
            returnFocus.focus();
          }
        }}
      >
        <DialogHeader className="shrink-0 border-b ps-5 pe-16 py-4 sm:ps-6">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain px-5 py-5 sm:px-6">
          {children}
        </div>
        {footer && (
          <DialogFooter className="m-0 shrink-0 rounded-none border-0 border-t bg-muted/30 px-5 py-3 sm:px-6">
            {footer}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
    <ConfirmDialog
      open={confirmDiscard}
      onOpenChange={setConfirmDiscard}
      title="تجاهل التغييرات غير المحفوظة؟"
      description="ستُغلق هذه النافذة دون حفظ التغييرات. يمكنك متابعة التحرير بدلاً من ذلك."
      cancelLabel="متابعة التحرير"
      confirmLabel="تجاهل التغييرات"
      onConfirm={() => { setConfirmDiscard(false); onClose(); }}
    />
    </ModalCloseContext.Provider>
  );
}

export function ErrorBanner({
  error,
  onRetry,
  retryLabel = 'إعادة المحاولة',
}: {
  error: string | null;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  if (!error) return null;
  return (
    <Alert variant="destructive" className="mb-4">
      <AlertCircle aria-hidden />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>{error}</span>
        {onRetry ? (
          <ShadcnButton type="button" size="sm" variant="outline" onClick={onRetry}>
            {retryLabel}
          </ShadcnButton>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

export function SuccessBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert className="mb-4 border-status-success/30 bg-status-success/10 text-status-success">
      <CheckCircle2 aria-hidden />
      <AlertDescription className="text-status-success">{message}</AlertDescription>
    </Alert>
  );
}

const BADGE_VARIANTS = {
  neutral: 'neutral',
  success: 'success',
  info: 'info',
  warning: 'warning',
  danger: 'danger',
} as const;

export function Badge({
  tone = 'neutral',
  className,
  children,
  ...props
}: ComponentProps<typeof ShadcnBadge> & { tone?: 'neutral' | 'success' | 'info' | 'warning' | 'danger' }) {
  const variant = BADGE_VARIANTS[tone] ?? 'neutral';
  return (
    <ShadcnBadge variant={variant} className={className} {...props}>
      {children}
    </ShadcnBadge>
  );
}

export function Empty({
  children,
  title,
  description,
  action,
}: {
  children?: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state-panel" data-tone="empty" role="status">
      <div className="flex max-w-md flex-col items-center gap-2">
        <Inbox className="size-6 text-muted-foreground" aria-hidden />
        {title ? <p className="font-medium">{title}</p> : null}
        {description ? <p className="muted">{description}</p> : null}
        {children ? <p className="muted">{children}</p> : null}
        {action ? <div className="page-actions mt-2 justify-center">{action}</div> : null}
      </div>
    </div>
  );
}

/** Reusable back link for drill-down pages; the arrow is RTL-aware. */
export function PageBack({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="w-fit gap-1 px-2" onClick={onClick}>
      <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden />
      {label}
    </Button>
  );
}

/** Reusable compact metric tile built from the shared shadcn card. */
export function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
}) {
  return (
    <ShadcnCard size="sm">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardDescription>{label}</CardDescription>
          {icon && <span className="text-muted-foreground/70">{icon}</span>}
        </div>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
        {hint && <CardDescription className="text-xs">{hint}</CardDescription>}
      </CardHeader>
    </ShadcnCard>
  );
}

/** Reusable bounded progress indicator with an ASCII percentage label. */
export function ProgressBar({
  value,
  tone = 'default',
  label = 'نسبة الإنجاز',
}: {
  value: number;
  tone?: 'default' | 'success' | 'warning';
  label?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const fill =
    tone === 'success' ? 'bg-status-success' : tone === 'warning' ? 'bg-status-warning' : 'bg-primary';
  return (
    <div className="flex items-center gap-2">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}%`}
        className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div className={cn('h-full rounded-full transition-all', fill)} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-12 shrink-0 text-start text-xs tabular-nums text-muted-foreground" dir="ltr">
        {pct}%
      </span>
    </div>
  );
}

/** Consistent label/value tile for 360 profile identity sections. */
export function InfoTile({
  label,
  value,
  dir,
  mono = false,
}: {
  label: string;
  value: ReactNode;
  dir?: 'ltr';
  mono?: boolean;
}) {
  return (
    <div className="min-w-0 border-s-2 ps-3">
      <small className="muted block">{label}</small>
      <strong className={cn('block text-start text-sm wrap-anywhere', mono && 'font-mono tabular-nums')} dir={dir}>
        {value}
      </strong>
    </div>
  );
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
