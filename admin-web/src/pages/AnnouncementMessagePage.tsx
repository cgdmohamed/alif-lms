import { useCallback, useEffect, useState } from 'react';
import { announcementsApi, formatDate } from '../api/client';
import type { AnnouncementMessage } from '../api/types';
import { Button, Card, Empty, ErrorBanner, errorText, PageBack } from '../components/ui';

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
          <Empty>جارٍ تحميل الإعلان...</Empty>
        ) : message ? (
          <article className="whitespace-pre-wrap text-sm leading-7" dir="auto">
            {message.body}
          </article>
        ) : (
          <Empty>تعذر عرض هذا الإعلان.</Empty>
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
