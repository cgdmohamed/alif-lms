import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Button, Modal, Input, Field } from '../components/ui';

type LearnerProfileRow = {
  id: string;
  ownerId: string;
  name: string;
  grade: string | null;
  userId: string | null;
  createdAt: string;
  owner: { id: string; name: string; email: string };
  entitlements: Array<{
    id: string;
    courseId: string;
    course: { title: string };
    source: string;
    status: string;
    startsAt: string;
    expiresAt: string;
    revokedAt: string | null;
    revocationReason: string | null;
  }>;
};

// formatDate is available for future entitlement expiry columns.

export function DirectLearnersPage() {
  const [profiles, setProfiles] = useState<LearnerProfileRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [grantTarget, setGrantTarget] = useState<LearnerProfileRow | null>(null);
  const [grantCourse, setGrantCourse] = useState('');
  const [grantMonths, setGrantMonths] = useState(3);
  const [grantNote, setGrantNote] = useState('');
  const [courses, setCourses] = useState<Array<{ id: string; title: string }>>([]);

  const load = useCallback(async () => {
    try {
      // Consume ALL order pages so no learner is invisible (review fix 2).
      // The admin list has no bulk-learner endpoint; we aggregate from every page.
      const seen = new Map<string, string>();
      let current = 1;
      let totalPages = 1;
      do {
        const result = await api<{
          items: Array<{ seats: Array<{ learnerProfileId: string; learnerName: string }> }>;
          totalPages: number;
        }>(`/storefront/admin/orders?page=${current}&pageSize=100`);
        for (const order of result.items) {
          for (const seat of order.seats) {
            if (!seen.has(seat.learnerProfileId)) {
              seen.set(seat.learnerProfileId, seat.learnerName);
            }
          }
        }
        totalPages = result.totalPages;
        current += 1;
      } while (current <= totalPages);
      setProfiles(Array.from(seen.entries()).map(([id, name]) => ({
        id, name, ownerId: '', grade: null, userId: null, createdAt: '', owner: { id: '', name: '', email: '' }, entitlements: [],
      })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل المتعلمين.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    // Use the platform-owner library listing, not the public storefront
    // catalog: the catalog is kill-switch-gated and only shows purchasable
    // courses, while manual grants can target ANY existing course and must
    // work even when the individuals channel is disabled (review fix 3).
    // Consume all pages: the server's shared pagination caps pageSize at 100,
    // so a single oversized request 400s and the picker stays empty.
    let active = true;
    const all: Array<{ id: string; title: string; status: string }> = [];
    const loadCourses = async () => {
      let current = 1;
      let totalPages = 1;
      do {
        const result = await api<{
          items: Array<{ id: string; title: string; status: string }>;
          totalPages: number;
        }>(`/library/courses?page=${current}&pageSize=100`);
        all.push(...result.items);
        totalPages = result.totalPages;
        current += 1;
      } while (current <= totalPages);
      if (active) setCourses(all);
    };
    loadCourses().catch(() => { if (active) setCourses([]); });
    return () => { active = false; };
  }, []);

  const submitGrant = async () => {
    if (!grantTarget || !grantCourse || grantMonths < 1) return;
    setBusy(true);
    setError(null);
    try {
      await api('/storefront/admin/entitlements/manual-grant', {
        method: 'POST',
        body: {
          learnerProfileId: grantTarget.id,
          courseId: grantCourse,
          periodMonths: grantMonths,
          note: grantNote || undefined,
        },
      });
      setGrantTarget(null);
      setGrantCourse('');
      setGrantMonths(3);
      setGrantNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المنح.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">متعلمو الأفراد</h1>

      {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

      {profiles === null ? (
        <div className="animate-pulse rounded-xl border p-8" />
      ) : profiles.length === 0 ? (
        <div className="rounded-xl border p-8 text-center text-muted-foreground">
          لا توجد ملفات تعلّم بعد.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="p-3 text-right font-medium">المتعلم</th>
                <th className="p-3 text-right font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {profiles.map((profile) => (
                <tr key={profile.id} className="border-b">
                  <td className="p-3 font-medium">{profile.name}</td>
                  <td className="p-3">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setGrantTarget(profile)}
                    >
                      منح يدوي
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Manual grant modal */}
      {grantTarget ? (
        <Modal
          title={`منح يدوي — ${grantTarget.name}`}
          onClose={() => setGrantTarget(null)}
          footer={
            <Button
              disabled={busy || !grantCourse}
              onClick={() => void submitGrant()}
            >
              {busy ? 'جارٍ المنح...' : 'منح الصلاحية'}
            </Button>
          }
        >
          <div className="space-y-3">
            <Field label="الدورة">
              <select
                value={grantCourse}
                onChange={(e) => setGrantCourse(e.target.value)}
                className="w-full rounded-md border bg-transparent px-3 py-2 text-sm"
              >
                <option value="">— اختر الدورة —</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>{course.title}</option>
                ))}
              </select>
            </Field>
            <Field label="مدة الوصول (أشهر)">
              <Input
                type="number"
                min={1}
                max={36}
                value={grantMonths}
                onChange={(e) => setGrantMonths(Number(e.target.value))}
              />
            </Field>
            <Field label="ملاحظة (اختياري)">
              <Input
                value={grantNote}
                onChange={(e) => setGrantNote(e.target.value)}
                placeholder="مثال: تعويض دعم فني"
              />
            </Field>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
