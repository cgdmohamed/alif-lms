import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { api, formatSar } from '../api/client';
import type { SearchGroupKey, SearchResult, SearchSelection } from '../api/types';
import { statusInfo, type StatusTone } from '../i18n/status';
import { Badge, Button, Empty, errorText } from './ui';

export type SearchIntent = 'default' | 'live';

const GROUP_ORDER: Array<{ key: SearchGroupKey; label: string }> = [
  { key: 'courses', label: 'الدورات' },
  { key: 'students', label: 'الطلاب' },
  { key: 'trainers', label: 'المدربون' },
  { key: 'invoices', label: 'الفواتير' },
  { key: 'schools', label: 'المدارس' },
];

function resultId(selection: SearchSelection): string {
  return 'id' in selection.item ? selection.item.id : selection.item.membershipId;
}

function optionElementId(prefix: string, group: SearchGroupKey, selection: SearchSelection): string {
  return `${prefix}-${group}-${resultId(selection)}`;
}

function describe(selection: SearchSelection): {
  title: string;
  subtitle: string;
  badge?: string;
  tone: StatusTone;
} {
  switch (selection.group) {
    case 'courses': {
      const status = statusInfo(selection.item.status, 'course');
      return {
        title: selection.item.title,
        subtitle: selection.item.targetAudience || 'الجمهور المستهدف غير محدد',
        badge: status.label,
        tone: status.tone,
      };
    }
    case 'students':
      return {
        title: selection.item.name,
        subtitle: [selection.item.schoolName, selection.item.className, selection.item.studentCode]
          .filter(Boolean)
          .join(' · '),
        badge: selection.item.email,
        tone: 'neutral',
      };
    case 'trainers': {
      const status = statusInfo(selection.item.status, 'member');
      return {
        title: selection.item.name,
        subtitle: `${selection.item.schoolName} · ${selection.item.email}`,
        badge: status.label,
        tone: status.tone,
      };
    }
    case 'invoices': {
      const status = statusInfo(selection.item.status, 'invoice');
      return {
        title: selection.item.number,
        subtitle: `${selection.item.schoolName} · ${formatSar(selection.item.totalHalalas)}`,
        badge: status.label,
        tone: status.tone,
      };
    }
    case 'schools': {
      const status = statusInfo(selection.item.status, 'school');
      return {
        title: selection.item.name,
        subtitle: `الكود: ${selection.item.code}`,
        badge: status.label,
        tone: status.tone,
      };
    }
  }
}

/** Header search: server returns only the groups the signed-in role may see. */
export function GlobalSearch({
  onResult,
}: {
  onResult: (selection: SearchSelection, intent?: SearchIntent) => void;
}) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const generatedId = useId();
  const optionIdPrefix = `global-search-${generatedId.replace(/:/g, '')}`;
  const listId = `${optionIdPrefix}-results`;

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResult(null);
      setError(null);
      setLoading(false);
      setActive(-1);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setResult(null);
    setActive(-1);
    const timer = window.setTimeout(() => {
      api<SearchResult>(`/search?q=${encodeURIComponent(trimmed)}`)
        .then((data) => {
          if (cancelled) return;
          setResult(data);
          setError(null);
          setOpen(true);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setResult(null);
          setError(errorText(err));
          setOpen(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const flat = useMemo(
    () =>
      GROUP_ORDER.flatMap(({ key }) =>
        (result?.groups[key] ?? []).map((item) => {
          const selection = { group: key, item } as SearchSelection;
          return {
            selection,
            id: optionElementId(optionIdPrefix, key, selection),
          };
        }),
      ),
    [result, optionIdPrefix],
  );

  const clear = () => {
    setQuery('');
    setResult(null);
    setError(null);
    setOpen(false);
    setActive(-1);
    inputRef.current?.focus();
  };

  const choose = (selection: SearchSelection, intent?: SearchIntent) => {
    onResult(selection, intent);
    setQuery('');
    setResult(null);
    setError(null);
    setOpen(false);
    setActive(-1);
    inputRef.current?.blur();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || flat.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => (current + 1) % flat.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) => (current <= 0 ? flat.length - 1 : current - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(flat[active >= 0 ? active : 0].selection);
    }
  };

  const showResults = open && query.trim().length >= 2;

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div className="relative">
        <Search
          className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => query.trim().length >= 2 && setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="بحث عام..."
          aria-label="بحث عام عن دورات وطلاب ومدربين وفواتير ومدارس"
          role="combobox"
          aria-expanded={showResults}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showResults && active >= 0 ? flat[active]?.id : undefined}
          className="h-10 w-full rounded-md border border-border bg-card/90 ps-9 pe-9 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={clear}
            aria-label="مسح البحث"
            className="absolute end-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>

      {showResults && (
        <div
          id={listId}
          role="listbox"
          aria-busy={loading}
          aria-label="نتائج البحث"
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-lg border bg-popover p-2 text-sm text-popover-foreground shadow-lg"
        >
          {error ? (
            <p role="alert" className="p-2 text-sm text-destructive">{error}</p>
          ) : loading && !result ? (
            <p role="status" aria-live="polite" className="p-2 text-sm text-muted-foreground">
              جارٍ البحث...
            </p>
          ) : flat.length === 0 ? (
            <Empty>لا توجد نتائج مطابقة.</Empty>
          ) : (
            GROUP_ORDER.map(({ key, label }) => {
              const items = result?.groups[key] ?? [];
              if (items.length === 0) return null;
              return (
                <div key={key} className="mb-2 last:mb-0" role="group" aria-label={label}>
                  <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{label}</p>
                  {items.map((item, index) => {
                    const selection = { group: key, item } as SearchSelection;
                    const flatIndex = flat.findIndex(
                      (entry) => entry.selection.group === key && entry.selection.item === item,
                    );
                    const info = describe(selection);
                    const id = optionElementId(optionIdPrefix, key, selection);
                    return (
                      <div
                        key={`${key}-${index}`}
                        className={`flex items-center gap-1 rounded-md ${
                          flatIndex === active ? 'bg-accent' : ''
                        }`}
                      >
                        <button
                          id={id}
                          type="button"
                          role="option"
                          aria-selected={flatIndex === active}
                          tabIndex={-1}
                          onMouseEnter={() => setActive(flatIndex)}
                          onClick={() => choose(selection)}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-start focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="min-w-0 flex-1">
                            <strong className="block truncate text-sm">{info.title}</strong>
                            <small className="block truncate text-xs text-muted-foreground" dir="auto">
                              {info.subtitle}
                            </small>
                          </span>
                          {info.badge && (
                            <Badge tone={info.tone} className="max-w-32 truncate">
                              {info.badge}
                            </Badge>
                          )}
                        </button>
                        {key === 'trainers' && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            tabIndex={-1}
                            aria-label={`لقاءات المدرسة لـ ${info.title}`}
                            onClick={() => choose(selection, 'live')}
                            className="me-1 shrink-0 text-xs"
                          >
                            لقاءات المدرسة
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
