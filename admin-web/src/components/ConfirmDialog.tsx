import type { ReactNode } from 'react';
import { AlertDialog as AlertDialogPrimitive } from 'radix-ui';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * One guarded confirmation pattern for destructive and live-state actions.
 * Radix handles focus return; the safe action is focused first and stays available
 * until the caller reports the action as busy.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  busyLabel = 'جارٍ التنفيذ...',
  busy = false,
  destructive = true,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  busy?: boolean;
  destructive?: boolean;
  error?: ReactNode;
  onConfirm: () => void | Promise<void>;
}) {
  return (
    <AlertDialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!busy) onOpenChange(nextOpen);
      }}
    >
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <AlertDialogPrimitive.Content
          className="fixed top-1/2 start-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rtl:translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-xl border border-border bg-popover p-5 text-sm text-popover-foreground shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <AlertDialogPrimitive.Title className="font-heading text-lg font-semibold">
            {title}
          </AlertDialogPrimitive.Title>
          {description ? (
            <AlertDialogPrimitive.Description className="text-sm leading-6 text-muted-foreground">
              {description}
            </AlertDialogPrimitive.Description>
          ) : null}
          {error ? <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
          <div className="mt-2 flex flex-wrap justify-end gap-2 border-t pt-4">
            <AlertDialogPrimitive.Cancel asChild>
              <Button type="button" variant="outline" autoFocus disabled={busy}>
                {cancelLabel}
              </Button>
            </AlertDialogPrimitive.Cancel>
            <Button
              type="button"
              variant={destructive ? 'destructive' : 'default'}
              disabled={busy}
              onClick={() => void onConfirm()}
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
              {busy ? busyLabel : confirmLabel}
            </Button>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}
