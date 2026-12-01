import { useCallback, useEffect, useState } from 'react';
import { announcementsApi, formatDate } from '../api/client';
import type { AnnouncementMessage } from '../api/types';
import { Button, Card, ErrorBanner, errorText, PageBack } from '../components/ui';
import { ErrorState, LoadingState } from '../components/system';

/** Recipient view: the server authorizes access from the user's notification receipt. */
export function AnnouncementMessagePage({
  announcementId,
  backLabel,
  onBack,
}: {
  announcementId: string;
  backLabel: string;
  onBack: () => void;
}) {
  const [message, setMessage] = useState<AnnouncementMessage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMessage(await announcementsApi.message(announcementId));
      setError(null);
    } catch (err) {
      setMessage(null);
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [announcementId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <PageBack label={backLabel} onClick={onBack} />
      <Card
        title={message?.title ?? 'الإعلان'}
        subtitle={message?.sentAt ? `أُرسل ${formatDate(message.sentAt)}` : undefined}
      >
        <ErrorBanner error={error} />
        {loading && !message ? (
          <LoadingState label="جارٍ تحميل الإعلان..." />
        ) : message ? (
          <article className="whitespace-pre-wrap text-sm leading-7" dir="auto">
            {message.body}
          </article>
        ) : (
          <ErrorState message={error ?? 'تعذر عرض هذا الإعلان.'} onRetry={() => void load()} />
        )}
        <div className="mt-4">
          <Button type="button" variant="outline" onClick={onBack}>
            العودة
          </Button>
        </div>
      </Card>
    </div>
  );
}
