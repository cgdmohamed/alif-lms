import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { ActivityBuilder } from './activity-builder/ActivityBuilder';
import { makeDefinition, validateDefinition, type ActivityDefinition } from './activity-builder/definition';
import { Button, Modal, errorText } from './ui';

/** Standalone activity shell: loads and saves one lesson definition via the API. */
export function ActivityDefinitionEditor({
  lessonId,
  lessonTitle,
  onClose,
  onSaved,
}: {
  lessonId: string;
  lessonTitle: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [definition, setDefinition] = useState<ActivityDefinition>(() => makeDefinition('SINGLE_CHOICE'));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api<ActivityDefinition>(`/activities/lessons/${lessonId}/definition`)
      .then((saved) => {
        if (!active) return;
        setDefinition(saved);
        setError(null);
      })
      .catch(() => {
        if (active) setDefinition(makeDefinition('SINGLE_CHOICE'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lessonId]);

  async function save() {
    const errors = validateDefinition(definition);
    if (errors.length > 0) {
      setError(errors[0]);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/activities/lessons/${lessonId}/definition`, {
        method: 'PUT',
        body: definition,
      });
      onSaved();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`منشئ الأنشطة: ${lessonTitle}`}
      onClose={onClose}
      wide
      footer={
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button type="button" disabled={busy || loading} onClick={() => void save()}>
            {busy ? 'جارٍ الحفظ...' : 'حفظ النشاط'}
          </Button>
        </div>
      }
    >
      {error ? <p className="mb-3 text-sm text-destructive">{error}</p> : null}
      {loading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">جارٍ تحميل التعريف...</p>
      ) : (
        <ActivityBuilder
          definition={definition}
          onChange={(next) => {
            setDefinition(next);
            setError(null);
          }}
        />
      )}
    </Modal>
  );
}
