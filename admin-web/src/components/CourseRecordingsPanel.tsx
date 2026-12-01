import { useCallback, useEffect, useState } from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { api, formatDate } from '../api/client';
import type { LivePlaybackSource, LiveSession, Paginated } from '../api/types';
import { Badge, Button, Empty, ErrorBanner, SuccessBanner } from './ui';
import { VideoPlayer } from './VideoPlayer';

/**
 * Course-scoped recording library. Playback URLs are resolved on demand because
 * they are short-lived; the list itself only carries recording state.
 */
export function CourseRecordingsPanel({
  courseId,
  onOpenSession,
}: {
  courseId: string;
  onOpenSession?: (session: LiveSession) => void;
}) {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [source, setSource] = useState<LivePlaybackSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<Paginated<LiveSession>>(
        `/live/sessions?courseId=${encodeURIComponent(courseId)}&pageSize=100`,
      );
      const recordings = result.items
        .filter((session) => session.status === 'ENDED' && session.hasRecording)
        .sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt));
      setSessions(recordings);
      setActiveId((current) => (recordings.some((session) => session.id === current) ? current : null));
      if (!recordings.some((session) => session.id === activeId)) setSource(null);
    } catch (err: unknown) {
      setSessions([]);
      setActiveId(null);
      setSource(null);
      setError(err instanceof Error ? err.message : 'تعذر تحميل التسجيلات.');
    } finally {
      setLoading(false);
    }
  }, [courseId, activeId]);

  useEffect(() => {
    void load();
    // Reload only when the course changes; user actions call load explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  const watch = useCallback(async (session: LiveSession) => {
    setBusyId(session.id);
    setError(null);
    setNotice(null);
    try {
      const next = await api<LivePlaybackSource>(`/live/sessions/${session.id}/playback`);
      if (!next.url) {
        setActiveId(null);
        setSource(null);
        setNotice('التسجيل غير متاح للمشاهدة حالياً. تحقق من إعدادات التخزين أو فترة الاحتفاظ.');
        return;
      }
      setSource(next);
      setActiveId(session.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'تعذر فتح التسجيل.');
    } finally {
      setBusyId(null);
    }
  }, []);

  const activeSession = sessions.find((session) => session.id === activeId) ?? null;

  return (
    <section className="space-y-3" aria-label="تسجيلات الدورة">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">تسجيلات اللقاءات</h2>
          <p className="muted tiny">أحدث اللقاءات المنتهية التي تم حفظ تسجيلها لهذه الدورة.</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={loading || busyId !== null}
          onClick={() => void load()}
        >
          <RefreshCw className="size-4" aria-hidden />
          تحديث
        </Button>
      </div>

      <ErrorBanner error={error} />
      <SuccessBanner message={notice} />

      {loading && sessions.length === 0 ? (
        <Empty>جارٍ تحميل التسجيلات...</Empty>
      ) : sessions.length === 0 ? (
        <Empty>لا توجد تسجيلات محفوظة لهذه الدورة بعد.</Empty>
      ) : (
        <div className="space-y-2">
          {sessions.map((session) => {
            const selected = session.id === activeId;
            return (
              <div
                key={session.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 transition ${
                  selected ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'border-border hover:border-primary/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="truncate" title={session.course?.title ?? 'لقاء مباشر'}>{session.course?.title ?? 'لقاء مباشر'}</strong>
                    <Badge tone="success">تسجيل متاح</Badge>
                  </div>
                  <p className="muted tiny">
                    {formatDate(session.endedAt ?? session.scheduledAt)}
                    {session.instructor?.name ? ` · ${session.instructor.name}` : ''}
                  </p>
                </div>
                <div className="row">
                  <Button
                    type="button"
                    variant={selected ? 'secondary' : 'outline'}
                    size="sm"
                    disabled={busyId !== null}
                    aria-label={`مشاهدة تسجيل ${formatDate(session.scheduledAt)}`}
                    onClick={() => void watch(session)}
                  >
                    <Play className="size-4" aria-hidden />
                    {busyId === session.id ? 'جارٍ التحميل...' : selected ? 'إعادة المشاهدة' : 'مشاهدة'}
                  </Button>
                  {onOpenSession ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onOpenSession(session)}
                    >
                      تفاصيل اللقاء
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeSession && source?.url ? (
        <div className="overflow-hidden rounded-lg border border-border">
          <VideoPlayer
            key={activeSession.id}
            src={source.url}
            title={`تسجيل ${activeSession.course?.title ?? 'اللقاء'}`}
            className="w-full"
          />
        </div>
      ) : null}
    </section>
  );
}
