import { useEffect, useState, type FormEvent } from 'react';
import { api, formatDate } from '../api/client';
import type { Course, Paginated, SchoolProfile } from '../api/types';
import { Button, ErrorBanner, errorText, Field, Input, Modal, ModalCancel, SearchableSelect, Textarea } from './ui';

type License = SchoolProfile['licenses'][number];

export type ComplimentaryCourseAction =
  | { kind: 'grant' }
  | { kind: 'extend' | 'revoke'; license: License };

export function ComplimentaryCourseDialog({
  schoolId, licenses, action, onClose, onSaved,
}: {
  schoolId: string;
  licenses: License[];
  action: ComplimentaryCourseAction;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [courseId, setCourseId] = useState('');
  const [seats, setSeats] = useState('');
  const [expiry, setExpiry] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const granting = action.kind === 'grant';
  const revoking = action.kind === 'revoke';
  const title = granting ? 'منح دورة مجانية' : revoking ? 'إلغاء المنحة المجانية' : 'تمديد المنحة المجانية';

  useEffect(() => {
    if (!granting) return;
    let cancelled = false;
    async function loadCourses() {
      const published: Course[] = [];
      try {
        let page = 1;
        while (!cancelled) {
          const result = await api<Paginated<Course>>(`/library/courses?status=PUBLISHED&pageSize=100&page=${page}`);
          published.push(...result.items);
          if (page >= result.totalPages) break;
          page += 1;
        }
        if (!cancelled) setCourses(published);
      } catch (err) {
        if (!cancelled) {
          setCourses([]);
          setError(errorText(err));
        }
      }
    }
    void loadCourses();
    return () => { cancelled = true; };
  }, [granting]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || (granting && !courseId)) return;
    setBusy(true);
    setError(null);
    try {
      const endpoint = '/billing/licenses/complimentary';
      if (action.kind === 'grant') {
        await api(endpoint, {
          method: 'POST',
          body: { schoolId, courseId, seats: Number(seats), expiresAt: new Date(expiry).toISOString(), reason },
        });
      } else {
        await api(`${endpoint}/${action.license.id}`, {
          method: 'PATCH',
          body: action.kind === 'extend'
            ? { action: 'extend', expiresAt: new Date(expiry).toISOString() }
            : { action: 'revoke' },
        });
      }
      onSaved(granting ? 'تم منح الدورة مجاناً' : revoking ? 'تم إلغاء المنحة المجانية' : 'تم تمديد المنحة المجانية');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const activeCourses = new Set(licenses
    .filter((license) => license.status === 'ACTIVE' && Date.parse(license.expiresAt) > Date.now())
    .map((license) => license.course.id));

  return (
    <Modal title={title} onClose={onClose} busy={busy} dirty={Boolean(courseId || seats || expiry || reason)}>
      <form onSubmit={save} className="space-y-4">
        <ErrorBanner error={error} />
        {action.kind === 'grant' ? (
          <>
            <p className="text-sm text-muted-foreground">تتاح الدورة للمدرسة فوراً دون إنشاء فاتورة.</p>
            <Field label="الدورة">
              <SearchableSelect
                value={courseId}
                onValueChange={setCourseId}
                placeholder={courses ? 'اختر دورة' : 'تحميل الدورات...'}
                disabled={busy || !courses}
                required
                options={(courses ?? []).map((course) => ({
                  value: course.id,
                  label: course.title,
                  disabled: activeCourses.has(course.id),
                  hint: activeCourses.has(course.id) ? 'يوجد ترخيص سارٍ' : undefined,
                }))}
              />
            </Field>
            <Field label="المقاعد">
              <Input type="number" min={1} max={2_147_483_647} step={1} required value={seats} onChange={(event) => setSeats(event.target.value)} />
            </Field>
            <Field label="سبب المنح">
              <Textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
          </>
        ) : (
          <p className="text-sm">
            {action.license.course.title} — {revoking
              ? 'سينتهي وصول المدرسة إلى الدورة عبر هذه المنحة فوراً.'
              : `الانتهاء الحالي: ${formatDate(action.license.expiresAt)}`}
          </p>
        )}
        {!revoking && (
          <Field label="تاريخ ووقت الانتهاء">
            <Input type="datetime-local" required value={expiry} onChange={(event) => setExpiry(event.target.value)} />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <ModalCancel disabled={busy}>{revoking ? 'رجوع' : 'إلغاء'}</ModalCancel>
          <Button type="submit" variant={revoking ? 'destructive' : 'default'} disabled={busy || (granting && !courseId)}>
            {granting ? 'تأكيد المنح' : revoking ? 'إلغاء المنحة' : 'تأكيد التمديد'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
