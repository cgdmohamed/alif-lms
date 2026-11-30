import { useCallback, useState, type ReactElement } from 'react';
import type { LiveSession } from '../../api/types';
import { changeSessionStatus } from '../schedule/sessionModel';
import { ConfirmDialog } from '../ui';

export type StatusAction = { session: LiveSession; action: 'start' | 'end' };

/** One confirm/apply flow for live status changes, shared by the live views. */
export function useSessionStatusChange({
  onApplied,
  onError,
  onClearError,
}: {
  onApplied: () => Promise<void> | void;
  onError: (error: unknown) => void;
  onClearError: () => void;
}) {
  const [confirming, setConfirming] = useState<StatusAction | null>(null);
  const [busy, setBusy] = useState(false);

  const request = useCallback((session: LiveSession, action: 'start' | 'end') => {
    setConfirming({ session, action });
  }, []);
  const cancel = useCallback(() => setConfirming(null), []);

  const apply = useCallback(async () => {
    if (!confirming) return;
    setBusy(true);
    onClearError();
    try {
      await changeSessionStatus(confirming.session, confirming.action);
      setConfirming(null);
      await onApplied();
    } catch (error) {
      setConfirming(null);
      onError(error);
    } finally {
      setBusy(false);
    }
  }, [confirming, onApplied, onError, onClearError]);

  const ending = confirming?.action === 'end';
  const dialog: ReactElement = (
    <ConfirmDialog
      visible={Boolean(confirming)}
      title={ending ? 'إنهاء اللقاء؟' : 'بدء اللقاء؟'}
      message={
        ending
          ? 'سيتوقف اللقاء فوراً ولن يتمكن الطلاب من الانضمام إليه.'
          : 'سيبدأ اللقاء الآن ويصبح متاحاً للطلاب للانضمام.'
      }
      consequence={`اللقاء: ${confirming?.session.course?.title ?? 'لقاء مباشر'}`}
      destructive={ending}
      confirmLabel={ending ? 'إنهاء اللقاء' : 'بدء اللقاء'}
      busy={busy}
      onConfirm={() => void apply()}
      onCancel={cancel}
    />
  );

  return { request, cancel, apply: () => void apply(), busy, dialog };
}
