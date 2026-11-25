import type { ReactNode } from 'react';

const SENSITIVE_KEY =
  /secret|token|password|credential|api[_-]?key|authorization|cookie|private[_-]?key|customer[_-]?id/i;
const SENSITIVE_INLINE =
  /(secret|token|password|api[_-]?key|authorization|customer[_-]?id)=([^&\s"']+)/gi;

/** Removes obvious credentials before any technical payload is rendered in the UI. */
export function redactSecrets(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') {
    return value.replace(SENSITIVE_INLINE, '$1=[محذوف]');
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) return '[دائري]';
    seen.add(value);
    return value.map((item) => redactSecrets(item, seen));
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) return '[دائري]';
    seen.add(value);
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        SENSITIVE_KEY.test(key) ? '[محذوف]' : redactSecrets(item, seen),
      ]),
    );
  }
  return value;
}

export function formatTechnicalJson(value: unknown): string {
  try {
    return JSON.stringify(redactSecrets(value), null, 2) ?? 'null';
  } catch {
    return 'تعذر عرض التفاصيل التقنية.';
  }
}

/** Collapsed, clearly labelled home for diagnostics that are not user-facing copy. */
export function TechnicalDetails({
  children,
  label = 'تفاصيل تقنية',
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <details className="rounded-lg border bg-muted/20 p-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {label}
      </summary>
      <div className="mt-3 space-y-2">{children}</div>
    </details>
  );
}

export function TechnicalJson({ value }: { value: unknown }) {
  return (
    <pre
      dir="ltr"
      className="max-h-64 overflow-auto rounded-md border bg-background p-3 text-start font-mono text-xs leading-5 text-foreground"
    >
      {formatTechnicalJson(value)}
    </pre>
  );
}
