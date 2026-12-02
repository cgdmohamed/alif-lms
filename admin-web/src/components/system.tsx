import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Inbox, LoaderCircle } from 'lucide-react';
import { cn } from 'cn';
import { Button } from './ui';

/**
 * Presentation-only layout and state primitives for the admin web app.
 * These components intentionally own no data fetching or domain logic.
 */

export type PageArchetype = 'dashboard' | 'data' | 'profile' | 'catalog' | 'analytics' | 'focus';

export function PageFrame({
  archetype = 'data',
  className,
  children,
}: {
  archetype?: PageArchetype;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('page-frame', `page-${archetype}`, className)} data-page={archetype}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  back,
  meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <header className="page-title">
      <div className="min-w-0 space-y-2">
        {back}
        {eyebrow ? <p className="text-xs font-medium text-primary">{eyebrow}</p> : null}
        <div>
          <h1><bdi>{title}</bdi></h1>
          {description ? <p className="muted mt-2 max-w-3xl">{description}</p> : null}
          {meta ? <div className="muted mt-2 flex flex-wrap gap-x-4 gap-y-1">{meta}</div> : null}
        </div>
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function PageSection({
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section className={cn('page-section', className)}>
      {title || actions ? (
        <div className="section-heading">
          <div className="min-w-0 space-y-1">
            {title ? <h2>{title}</h2> : null}
            {description ? <p className="muted">{description}</p> : null}
          </div>
          {actions ? <div className="page-actions">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn('min-w-0', contentClassName)}>{children}</div>
    </section>
  );
}

export function Toolbar({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('filter-bar', className)}>{children}</div>;
}

export function StatGrid({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4', className)}>
      {children}
    </div>
  );
}

export function StatePanel({
  tone = 'empty',
  title,
  description,
  action,
  icon,
  className,
}: {
  tone?: 'empty' | 'loading' | 'error' | 'success';
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  const defaultIcon =
    tone === 'loading' ? (
      <LoaderCircle className="size-6 animate-spin text-primary" aria-hidden />
    ) : tone === 'error' ? (
      <AlertCircle className="size-6 text-destructive" aria-hidden />
    ) : tone === 'success' ? (
      <CheckCircle2 className="size-6 text-status-success" aria-hidden />
    ) : (
      <Inbox className="size-6 text-muted-foreground" aria-hidden />
    );

  return (
    <div
      className={cn('state-panel', className)}
      data-tone={tone}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-busy={tone === 'loading' || undefined}
    >
      <div className="flex max-w-md flex-col items-center gap-2">
        {icon ?? defaultIcon}
        <p className="font-medium">{title}</p>
        {description ? <p className="muted">{description}</p> : null}
        {action ? <div className="page-actions mt-2 justify-center">{action}</div> : null}
      </div>
    </div>
  );
}

export function LoadingState({
  label = 'جارٍ التحميل...',
  description,
  className,
}: {
  label?: string;
  description?: ReactNode;
  className?: string;
}) {
  return (
    <StatePanel
      tone="loading"
      title={label}
      description={description ?? 'ننتظر البيانات المطلوبة لإكمال هذه الشاشة.'}
      className={className}
    />
  );
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return <StatePanel tone="empty" title={title} description={description} action={action} className={className} />;
}

export function ErrorState({
  message,
  onRetry,
  retryLabel = 'إعادة المحاولة',
  className,
}: {
  message: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <StatePanel
      tone="error"
      title="تعذّر تحميل البيانات"
      description={message}
      action={
        onRetry ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : undefined
      }
      className={className}
    />
  );
}

export function BusyButton({
  busy,
  busyLabel,
  children,
  disabled,
  ...props
}: ComponentPropsWithoutRef<typeof Button> & {
  busy?: boolean;
  busyLabel?: ReactNode;
}) {
  return (
    <Button {...props} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
      {busy ? (busyLabel ?? children) : children}
    </Button>
  );
}

export function SelectionCard({
  selected,
  onSelect,
  label,
  description,
  icon,
  className,
  single = false,
}: {
  selected: boolean;
  onSelect: () => void;
  label: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  className?: string;
  single?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn('selection-card', className)}
      role={single ? 'radio' : 'checkbox'}
      aria-checked={selected}
      onClick={onSelect}
    >
      {icon ? <span className="text-primary">{icon}</span> : null}
      <span className="font-medium">{label}</span>
      {description ? <span className="muted text-xs">{description}</span> : null}
    </button>
  );
}
