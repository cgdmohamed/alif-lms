import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock3, Send } from 'lucide-react';
import { api, formatDate } from '../api/client';
import type { Course, CourseAccess, CourseAccessRequest, LiveSession } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { CourseCover } from '../components/CourseCover';
import { CourseRecordingsPanel } from '../components/CourseRecordingsPanel';
import {
  Badge,
  Button,
  Empty,
  ErrorBanner,
  errorText,
  PageBack,
  SuccessBanner,
} from '../components/ui';
import { PageHeader, PageSection, LoadingState } from '@/components/system';

const ACCESS_LABELS: Record<string, string> = {
  NO_LICENSE: 'لا يوجد ترخيص لهذه الدورة',
  OVER_CAPACITY: 'المقاعد المرخصة مكتملة',
  NOT_ASSIGNED: 'لم يتم تعيينك لهذه الدورة',
};

/** Dedicated read-only catalog page; licensed course content is never fetched here. */
export function CourseDetailsPage({
  courseId,
  backLabel,
  onBack,
  onOpenSession,
}: {
  courseId: string;
  backLabel: string;
  onBack: () => void;
  onOpenSession?: (session: LiveSession) => void;
}) {
  const { me } = useAuth();
  // Only school admins may list or create access requests; teachers and
  // instructors get a read-only catalog view after a global-search click.
  const canRequest = Boolean(
    me?.memberships.some((m) => m.role === 'SCHOOL_ADMIN'),
  );
  const [course, setCourse] = useState<Course | null>(null);
  const [access, setAccess] = useState<CourseAccess | null>(null);
  const [requests, setRequests] = useState<CourseAccessRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catalogCourse, courseAccess, mine] = await Promise.all([
        api<Course>(`/library/catalog/courses/${courseId}`),
        api<CourseAccess>(`/billing/access/${courseId}`),
        canRequest
          ? api<CourseAccessRequest[]>('/library/access-requests/mine')
          : Promise.resolve([] as CourseAccessRequest[]),
      ]);
      setCourse(catalogCourse);
      setAccess(courseAccess);
      setRequests(mine);
    } catch (err: unknown) {
      setCourse(null);
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [courseId, canRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  const pending = requests.some(
    (request) => request.courseId === courseId && request.status === 'PENDING',
  );
  const hasAccess = access?.allowed === true;
  const actionLabel = loading
    ? 'جارٍ التحميل...'
    : hasAccess
      ? 'لديك وصول بالفعل'
      : pending
        ? 'تم إرسال طلب الوصول'
        : 'طلب الوصول';
  const ActionIcon = hasAccess ? CheckCircle2 : pending ? Clock3 : Send;

  const requestAccess = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/library/courses/${courseId}/access-request`, {
        method: 'POST',
        body: { seats: 5 },
      });
      setNotice('تم إرسال طلب الوصول. سيتم مراجعته من قِبل مدير المنصة.');
      await load();
    } catch (err: unknown) {
      setError(errorText(err));
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-stack">
      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      {loading && !course ? (
        <LoadingState label="جارٍ تحميل تفاصيل الدورة..." />
      ) : !course ? (
        <Empty>تعذر تحميل تفاصيل الدورة.</Empty>
      ) : (
        <>
          <PageHeader
            title={course.title}
            description="معلومات الدورة المنشورة وطلب الوصول إليها."
            back={<PageBack label={backLabel} onClick={onBack} />}
            actions={
              canRequest ? (
                <Button
                  type="button"
                  disabled={hasAccess || pending || busy || loading}
                  onClick={() => void requestAccess()}
                >
                  <ActionIcon className="size-4" aria-hidden />
                  {busy ? 'جارٍ الإرسال...' : actionLabel}
                </Button>
              ) : undefined
            }
          />

          <PageSection
            title="نظرة عامة"
            description="تظهر هنا بيانات الكتالوج فقط، بينما تُعرض محتويات الدورة بعد منح الترخيص."
          >
            <div className="space-y-4">
              <CourseCover
                title={course.title}
                coverUrl={course.coverUrl}
                coverType={course.coverType}
              />
              {(course.categories?.length ?? 0) > 0 && (
                <div className="flex flex-wrap gap-2">
                  {course.categories?.map((category) => (
                    <Badge key={category.id} tone="info">
                      {category.name}
                    </Badge>
                  ))}
                </div>
              )}
              <div>
                <p className="text-xs text-muted-foreground">الوصف</p>
                <p className="text-sm">{course.description || 'لا يوجد وصف'}</p>
              </div>
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">الجمهور المستهدف</dt>
                  <dd className="font-medium">{course.targetAudience || 'غير محدد'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">المدة</dt>
                  <dd className="font-medium">{course.lengthLabel || 'غير محدد'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">إجمالي الطلاب</dt>
                  <dd className="font-medium tabular-nums" dir="ltr">
                    {course.totalStudents ?? 0}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">طلاب مدرستك</dt>
                  <dd className="font-medium tabular-nums" dir="ltr">
                    {course.schoolStudents ?? 0}
                  </dd>
                </div>
              </dl>
            </div>
          </PageSection>

          <CourseRecordingsPanel courseId={courseId} onOpenSession={onOpenSession} />

          <PageSection title="حالة الوصول" description="تُحدَّث الحالة بعد مراجعة مدير المنصة للطلب" className="p-3">
            {hasAccess ? (
              <p className="text-sm">مدرستك تملك ترخيصاً فعّالاً لهذه الدورة.</p>
            ) : pending ? (
              <p className="text-sm">طلب الوصول قيد المراجعة.</p>
            ) : (
              <p className="text-sm">
                {access?.reason ? ACCESS_LABELS[access.reason] ?? 'لا يوجد وصول حالياً' : 'لا يوجد وصول حالياً'}
              </p>
            )}
            {requests.some((request) => request.courseId === courseId) && (
              <p className="mt-2 text-xs text-muted-foreground">
                آخر تحديث للطلب: {formatDate(requests.find((r) => r.courseId === courseId)?.updatedAt)}
              </p>
            )}
          </PageSection>
        </>
      )}
    </div>
  );
}
