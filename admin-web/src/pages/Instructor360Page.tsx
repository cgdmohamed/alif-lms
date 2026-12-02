import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  ClipboardCheck,
  RefreshCw,
  TrendingUp,
  UsersRound,
} from 'lucide-react';
import { formatDate, formatTime, instructorApi } from '../api/client';
import type { Instructor360, InstructorAssignment, InstructorSession, Paginated } from '../api/types';
import { StatusBadge } from '../components/StatusBadge';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBanner,
  errorText,
  PageBack,
  Pagination,
  ProgressBar,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui';
import { EmptyState, ErrorState, LoadingState, PageHeader, PageSection } from '../components/system';
import { MetricBars } from '../components/MetricBars';

const DAY_LABELS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function availabilityText(profile: Instructor360 | null): string {
  if (!profile) return '—';
  if (profile.identity.availability.length === 0) return 'دون قيود';
  return profile.identity.availability
    .map((window) => `${DAY_LABELS[window.day] ?? window.day} ${window.start}–${window.end}`)
    .join('، ');
}

function SessionRows({ sessions, showAssignment }: { sessions: InstructorSession[]; showAssignment?: boolean }) {
  return (
    <div className="table-wrap">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>الدورة</TableHead>
            <TableHead>المدرسة</TableHead>
            <TableHead>الموعد</TableHead>
            <TableHead>الحالة</TableHead>
            <TableHead>الحضور</TableHead>
            {showAssignment && <TableHead>تاريخ التعيين</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sessions.map((session) => (
            <TableRow key={session.id}>
              <TableCell>{session.course?.title ?? '—'}</TableCell>
              <TableCell>{session.school?.name ?? '—'}</TableCell>
              <TableCell>
                {formatDate(session.scheduledAt)} · {formatTime(session.scheduledAt)}
              </TableCell>
              <TableCell><StatusBadge status={session.status} domain="live" /></TableCell>
              <TableCell dir="ltr" className="tabular-nums">{session.attendanceCount ?? '—'}</TableCell>
              {showAssignment && <TableCell>{formatDate(session.assignedAt)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function AssignmentRows({ items }: { items: InstructorAssignment[] }) {
  return (
    <div className="table-wrap">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>النوع</TableHead>
            <TableHead>الدورة / المجموعة</TableHead>
            <TableHead>المدرسة</TableHead>
            <TableHead>الموعد</TableHead>
            <TableHead>الحالة</TableHead>
            <TableHead>الحضور</TableHead>
            <TableHead>تاريخ التعيين</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={`${item.kind}-${item.id}`}>
              <TableCell>
                <Badge tone={item.kind === 'COURSE_RUN' ? 'info' : 'neutral'}>
                  {item.kind === 'COURSE_RUN' ? 'مجموعة تدريبية' : 'لقاء'}
                </Badge>
              </TableCell>
              <TableCell>
                {item.runName ? `${item.course.title} — ${item.runName}` : item.course.title}
                {item.runRole && (
                  <small className="muted block">
                    {item.runRole === 'LEAD' ? 'المحاضر الرئيسي' : 'محاضر إضافي'}
                  </small>
                )}
              </TableCell>
              <TableCell>{item.school.name}</TableCell>
              <TableCell>
                {item.scheduledAt
                  ? `${formatDate(item.scheduledAt)} · ${formatTime(item.scheduledAt)}`
                  : '—'}
              </TableCell>
              <TableCell>
                <StatusBadge
                  status={item.status}
                  domain={item.kind === 'COURSE_RUN' ? 'courseRun' : 'live'}
                />
              </TableCell>
              <TableCell dir="ltr">{item.attendanceCount ?? '—'}</TableCell>
              <TableCell>{formatDate(item.assignedAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function Instructor360Page({
  instructorId,
  instructorName,
  backLabel,
  onBack,
}: {
  instructorId: string;
  instructorName: string;
  backLabel: string;
  onBack: () => void;
}) {
  const [profile, setProfile] = useState<Instructor360 | null>(null);
  const [history, setHistory] = useState<Paginated<InstructorAssignment>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextProfile, nextHistory] = await Promise.all([
        instructorApi.profile(instructorId),
        instructorApi.assignments(instructorId, { page, pageSize: 10 }),
      ]);
      setProfile(nextProfile);
      setHistory(nextHistory);
      if (nextHistory.totalPages > 0 && page > nextHistory.totalPages) setPage(nextHistory.totalPages);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [instructorId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="page-stack">
      <PageHeader
        back={<PageBack label={backLabel} onClick={onBack} />}
        title="ملف المحاضر 360"
        description={instructorName}
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className="size-4" aria-hidden />
            تحديث
          </Button>
        }
      />

      <ErrorBanner error={error} />
      {loading && !profile ? <LoadingState label="جارٍ تحميل ملف المحاضر..." /> : null}

      {profile && (
        <>
          <PageSection title="الهوية والسياق" description="بيانات الاعتماد وأوقات العمل الحالية">
            <div className="kv-list">
              <div><span className="muted">الاسم</span><strong>{profile.identity.name}</strong></div>
              <div><span className="muted">البريد الإلكتروني</span><strong dir="ltr">{profile.identity.email}</strong></div>
              <div><span className="muted">الحالة</span><strong><StatusBadge status={profile.identity.active ? 'ACTIVE' : 'INACTIVE'} domain="member" /></strong></div>
              <div><span className="muted">التخصصات</span><strong>{profile.identity.specializations.join('، ') || '—'}</strong></div>
              <div><span className="muted">الأوقات المتاحة</span><strong>{availabilityText(profile)}</strong></div>
              <div><span className="muted">تواريخ الإجازة</span><strong dir="ltr">{profile.identity.blackoutDates.join('، ') || '—'}</strong></div>
            </div>
          </PageSection>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <StatCard
              label="دورات مسندة"
              value={profile.summary.assignedCourses}
              hint="حسب لقاءات المحاضر"
              icon={<BookOpen className="size-4" aria-hidden />}
            />
            <StatCard
              label="اللقاءات"
              value={profile.summary.sessions}
              hint={`${profile.summary.endedSessions} لقاء منتهٍ`}
              icon={<CalendarClock className="size-4" aria-hidden />}
            />
            <StatCard
              label="سجلات الحضور"
              value={profile.summary.attendanceRecords}
              hint="حضور الطلاب في لقاءاته"
              icon={<UsersRound className="size-4" aria-hidden />}
            />
          </div>

          <Card title="الدورات المسندة" subtitle={`${profile.courses.length} دورة`}>
            {profile.courses.length > 0 && (
              <div className="mb-6 grid gap-6 border-b pb-6 lg:grid-cols-2">
                <MetricBars
                  description="عدد اللقاءات المرتبطة بكل دورة في كامل ملف المحاضر."
                  items={profile.courses.map((course) => ({ label: course.title || '—', value: course.sessions, formatted: String(course.sessions) }))}
                />
                <MetricBars
                  description="عدد المتعلمين الحاضرين حسب الدورة؛ مقارنة حالية وليست اتجاهاً زمنياً."
                  items={profile.courses.map((course) => ({ label: course.title || '—', value: course.attendedLearners, formatted: String(course.attendedLearners) }))}
                />
              </div>
            )}
            {profile.courses.length === 0 ? (
              <Empty>لا توجد دورات مسندة لهذا المحاضر.</Empty>
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>الدورة</TableHead>
                      <TableHead>اللقاءات</TableHead>
                      <TableHead>الحضور</TableHead>
                      <TableHead>آخر موعد</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {profile.courses.map((course) => (
                      <TableRow key={course.courseId}>
                        <TableCell>{course.title || '—'}</TableCell>
                        <TableCell dir="ltr" className="tabular-nums">{course.sessions}</TableCell>
                        <TableCell dir="ltr" className="tabular-nums">{course.attendedLearners}</TableCell>
                        <TableCell>{formatDate(course.lastScheduledAt ?? undefined)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>

          <Card title="سجل التعيينات" subtitle={`${history.total} تعيين`}>
            {history.items.length === 0 ? (
              <Empty>لا توجد تعيينات لهذا المحاضر.</Empty>
            ) : (
              <>
                <AssignmentRows items={history.items} />
                <Pagination {...history} onPageChange={setPage} />
              </>
            )}
          </Card>

          <Card title="النتائج والنشاط" subtitle="مخرجات اللقاءات وسجل التدقيق">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm">
                    <TrendingUp className="size-4 text-muted-foreground" aria-hidden />
                    متوسط الدرجات
                  </span>
                  <Badge tone="info"><span dir="ltr" className="tabular-nums">{profile.results.averageScorePercent}%</span></Badge>
                </div>
                <ProgressBar
                  value={profile.results.averageScorePercent}
                  label="متوسط درجات أنشطة المحاضر"
                />
                <p className="muted text-sm">
                  {profile.results.runs} تشغيلاً · {profile.results.graded} مُقيَّم · آخر إنهاء{' '}
                  {formatDate(profile.results.lastCompletedAt ?? undefined)}
                </p>
              </div>
              <div className="space-y-2">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <ClipboardCheck className="size-4 text-muted-foreground" aria-hidden />
                  آخر التغييرات
                </p>
                {profile.activity.length === 0 ? (
                  <Empty>لا يوجد نشاط مسجّل.</Empty>
                ) : (
                  profile.activity.map((item) => (
                    <div key={item.id} className="rounded-lg border bg-muted/30 p-2 text-sm">
                      <span className="font-mono text-xs" dir="ltr">{item.action}</span>
                      <span className="muted block text-xs">{formatDate(item.at)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </Card>

          <Card title="اللقاءات الأخيرة" subtitle="آخر 50 لقاءً ضمن نطاق الصلاحية">
            {profile.sessions.length === 0 ? (
              <Empty>لا توجد لقاءات حديثة.</Empty>
            ) : (
              <SessionRows sessions={profile.sessions} />
            )}
          </Card>
        </>
      )}

      {!loading && !profile && error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : null}
      {!loading && !profile && !error ? <EmptyState title="تعذر تحميل الملف." /> : null}
    </div>
  );
}
