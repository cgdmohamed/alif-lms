import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { Paginated } from '../api/types';
import { Button, Card, ErrorBanner, errorText, Input, Pagination, SuccessBanner } from './ui';

type PendingRun = {
  id: string;
  studentName: string;
  studentEmail: string | null;
  courseTitle: string;
  lessonTitle: string;
  instructions: string;
  parts: Part[];
};

type Part = {
  attemptId: string | null;
  prompt: string;
  guidance: string;
  answer: string;
  maxScore: number;
};

/** Open-ended activity answers waiting for a grade. Hidden while there are none. */
export function PendingActivities() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<Paginated<PendingRun> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Paginated<PendingRun>>(`/library/attempt-runs/pending?page=${page}&pageSize=${pageSize}`)
      .then((data) => {
        if (data.items.length === 0 && page > 1) setPage(page - 1);
        else setResult(data);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [page, pageSize]);

  useEffect(() => load(), [load]);

  const grade = async (event: FormEvent<HTMLFormElement>, run: PendingRun, part: Part) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusyId(part.attemptId ?? run.id);
    setError(null);
    setNotice(null);
    try {
      await api(`/library/attempt-runs/${run.id}/grade`, {
        method: 'PATCH',
        body: {
          points: Number(form.get('points')),
          feedback: String(form.get('feedback') ?? ''),
          ...(part.attemptId ? { attemptId: part.attemptId } : {}),
        },
      });
      setNotice(`تم تصحيح إجابة ${run.studentName}.`);
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  };

  if (!error && !notice && !result?.items.length) return null;

  return (
    <Card title="أنشطة بانتظار التصحيح" subtitle={result?.total ? `${result.total} إجابة` : undefined}>
      <ErrorBanner error={error} />
      <SuccessBanner message={notice} />
      <div className="space-y-3">
        {result?.items.flatMap((run) =>
          run.parts.map((part) => (
            <form
              key={part.attemptId ?? run.id}
              className="space-y-2 rounded-lg border border-border bg-muted/20 p-3"
              onSubmit={(event) => void grade(event, run, part)}
            >
              <div>
                <strong>{run.studentName}</strong>
                <small className="muted block">{run.courseTitle} · {run.lessonTitle}</small>
              </div>
              {run.instructions && <p className="whitespace-pre-wrap text-sm">{run.instructions}</p>}
              {part.prompt && <p className="whitespace-pre-wrap text-sm">{part.prompt}</p>}
              {part.guidance && <p className="muted whitespace-pre-wrap text-sm">إرشاد التصحيح: {part.guidance}</p>}
              <p className="whitespace-pre-wrap rounded-md border border-border bg-background p-2 text-sm">{part.answer}</p>
              <div className="grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
                <Input
                  name="points"
                  type="number"
                  required
                  min={0}
                  max={part.maxScore}
                  aria-label={`درجة ${run.studentName}`}
                  placeholder={`من ${part.maxScore}`}
                />
                <Input name="feedback" aria-label={`ملاحظة ${run.studentName}`} placeholder="ملاحظة للطالب (اختياري)" />
                <Button type="submit" disabled={busyId !== null}>حفظ الدرجة</Button>
              </div>
            </form>
          )),
        )}
      </div>
      {result && result.totalPages > 1 && (
        <Pagination
          page={result.page}
          pageSize={result.pageSize}
          total={result.total}
          totalPages={result.totalPages}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      )}
    </Card>
  );
}
