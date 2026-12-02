import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  BookOpenCheck,
  CalendarCheck2,
  ClipboardCheck,
  ClipboardList,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { api, formatDate } from '../api/client';
import type { AccessDenialReason, StudentProfile } from '../api/types';
import { ROLE_LABELS } from '../components/Layout';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBanner,
  errorText,
  PageBack,
  ProgressBar,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../components/ui';
import { ErrorState, LoadingState, PageHeader, PageSection } from '../components/system';
import { StatusBadge } from '../components/StatusBadge';
import { statusLabel } from '../i18n/status';

const ACCESS_LABELS: Record<AccessDenialReason, string> = {
  NO_LICENSE: 'لا يوجد ترخيص',
  OVER_CAPACITY: 'تجاوز عدد المقاعد',
  NOT_ASSIGNED: 'غير مُسند للطالب',
};

const ACTIVITY_LABELS: Record<string, string> = {
  ATTEMPT: 'اختبار',
  SUBMISSION: 'تسليم',
  ATTENDANCE: 'حضور لقاء',
  PROGRESS: 'تقدّم',
};

export function Student360Page({
  schoolId,
  initialMembershipId,
  backLabel,
  onBack,
}: {
  schoolId: string;
  initialMembershipId?: string;
  backLabel: string;
  onBack: () => void;
}) {
  const [membershipId, setMembershipId] = useState(initialMembershipId ?? '');
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialMembershipId) setMembershipId(initialMembershipId);
  }, [initialMembershipId]);

  const load = useCallback(() => {
    if (!schoolId || !membershipId) {
      setProfile(null);
      return;
    }
    setLoading(true);
    setError(null);
    api<StudentProfile>(`/schools/${schoolId}/profiles/students/${membershipId}`)
      .then(setProfile)
      .catch((err: unknown) => {
        setProfile(null);
        setError(errorText(err));
      })
      .finally(() => setLoading(false));
  }, [schoolId, membershipId]);

  useEffect(load, [load]);

  return (
    <div className="page-stack">
      <PageHeader
        back={<PageBack label={backLabel} onClick={onBack} />}
        title={profile?.identity.name ?? 'ملف الطالب'}
        description="نظرة شاملة على الهوية والوصول والتقدّم والتسليمات والنشاط."
        actions={
          membershipId ? (
            <Button type="button" variant="ghost" onClick={load} disabled={loading}>
              <RefreshCw className="size-4" aria-hidden />
              تحديث
            </Button>
          ) : undefined
        }
      />

      <ErrorBanner error={error} />

      {!schoolId || !membershipId ? (
        <Empty>افتح ملف طالب من قائمة الأعضاء أو من ملف المدرسة.</Empty>
      ) : loading && !profile ? (
        <LoadingState label="جارٍ تحميل الملف..." />
      ) : profile ? (
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">نظرة عامة</TabsTrigger>
            <TabsTrigger value="courses">الدورات والتقدّم</TabsTrigger>
            <TabsTrigger value="activity">التسليمات واللقاءات</TabsTrigger>
            <TabsTrigger value="log">سجل النشاط</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4">
            <PageSection title="الهوية والدخول" description="بيانات الطالب ورمز دخوله">
              <div className="kv-list">
                <div><span className="muted">الاسم</span><strong>{profile.identity.name}</strong></div>
                <div><span className="muted">الإيميل</span><strong dir="ltr">{profile.identity.email}</strong></div>
                <div><span className="muted">رمز الدخول</span><strong dir="ltr" className="font-mono tabular-nums">{profile.identity.studentCode ?? '—'}</strong></div>
                <div><span className="muted">المدرسة</span><strong>{profile.identity.school.name}</strong></div>
                <div><span className="muted">الصف</span><strong>{profile.identity.classGroup?.name ?? '—'}</strong></div>
                <div><span className="muted">الحالة</span><strong>{statusLabel(profile.identity.status, 'member')}</strong></div>
                <div><span className="muted">تاريخ الانضمام</span><strong>{formatDate(profile.identity.joinedAt)}</strong></div>
                <div><span className="muted">الدور</span><strong>{ROLE_LABELS.STUDENT}</strong></div>
              </div>
            </PageSection>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard label="دورات مُسندة" value={profile.summary.assignedCourses} icon={<BookOpenCheck className="size-4" aria-hidden />} />
              <StatCard label="دورات متاحة" value={profile.summary.accessibleCourses} icon={<BookOpen className="size-4" aria-hidden />} />
              <StatCard label="متوسط التقدّم" value={`${profile.summary.averageProgress}%`} icon={<TrendingUp className="size-4" aria-hidden />} />
              <StatCard label="محاولات الاختبارات" value={profile.summary.quizAttempts} icon={<ClipboardCheck className="size-4" aria-hidden />} />
              <StatCard label="تسليمات" value={profile.summary.submissions} icon={<ClipboardList className="size-4" aria-hidden />} />
              <StatCard label="لقاءات حضرها" value={profile.summary.attendedSessions} icon={<CalendarCheck2 className="size-4" aria-hidden />} />
            </div>
          </TabsContent>

          <TabsContent value="courses" className="space-y-4">
            <Card title="الدورات والوصول" subtitle="التراخيص والمقاعد والتقدّم ونتائج الاختبارات">
              {profile.courses.length === 0 ? (
                <Empty>لا توجد دورات مُسندة لهذا الطالب.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الدورة</TableHead>
                        <TableHead>الإسناد</TableHead>
                        <TableHead>الترخيص</TableHead>
                        <TableHead>الوصول</TableHead>
                        <TableHead>التقدّم</TableHead>
                        <TableHead>الاختبارات</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.courses.map((course) => (
                        <TableRow key={course.courseId}>
                          <TableCell>
                            <strong>{course.title}</strong>
                            <small className="muted block">
                              {statusLabel(course.courseStatus, 'course')}
                            </small>
                          </TableCell>
                          <TableCell>
                            {course.assignment ? (
                              <div className="flex flex-col gap-1">
                                <StatusBadge
                                  status={course.assignment.target}
                                  domain="assignmentTarget"
                                />
                                <small className="muted">
                                  {course.assignment.target === 'CLASS'
                                    ? course.assignment.className ?? '—'
                                    : 'إسناد مباشر'}
                                </small>
                              </div>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                          <TableCell>
                            {course.license ? (
                              <div className="flex flex-col gap-1">
                                <StatusBadge status={course.license.status} domain="license" />
                                <small className="muted" dir="ltr">
                                  {course.license.used}/{course.license.seats} · {formatDate(course.license.expiresAt)}
                                </small>
                              </div>
                            ) : (
                              <Badge tone="danger">{ACCESS_LABELS.NO_LICENSE}</Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <Badge tone={course.access.allowed ? 'success' : 'danger'}>
                              {course.access.allowed
                                ? 'مسموح'
                                : (course.access.reason ? ACCESS_LABELS[course.access.reason] : 'ممنوع')}
                            </Badge>
                          </TableCell>
                          <TableCell className="min-w-40">
                            <ProgressBar
                              value={course.progress?.pct ?? 0}
                              tone={(course.progress?.pct ?? 0) >= 80 ? 'success' : 'default'}
                              label={`تقدّم ${course.title}`}
                            />
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-0.5 text-xs">
                              <span>
                                المحاولات: <strong dir="ltr">{course.quiz.attempts}</strong>
                              </span>
                              <span>
                                إجابات صحيحة: <strong dir="ltr">{course.quiz.correct}</strong>
                              </span>
                              <span>
                                متوسط الدرجة: <strong dir="ltr">{course.quiz.averageScore}</strong>
                              </span>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="activity" className="space-y-4">
            <Card title="التسليمات" subtitle="الواجبات المُسلَّمة ودرجاتها">
              {profile.submissions.length === 0 ? (
                <Empty>لا توجد تسليمات.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الدرس</TableHead>
                        <TableHead>الدورة</TableHead>
                        <TableHead>الحالة</TableHead>
                        <TableHead>الدرجة</TableHead>
                        <TableHead>التاريخ</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.submissions.map((submission) => (
                        <TableRow key={submission.id}>
                          <TableCell>{submission.lessonTitle}</TableCell>
                          <TableCell>{submission.courseTitle}</TableCell>
                          <TableCell><StatusBadge status={submission.status} domain="submission" /></TableCell>
                          <TableCell dir="ltr">
                            {submission.points ?? '—'}{submission.maxPoints != null ? ` / ${submission.maxPoints}` : ''}
                          </TableCell>
                          <TableCell>{formatDate(submission.submittedAt)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>

            <Card title="اللقاءات" subtitle="اللقاءات المرتبطة بدورات الطالب وحضوره الفعلي">
              {profile.liveSessions.length === 0 ? (
                <Empty>لا توجد لقاءات مرتبطة.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الدورة</TableHead>
                        <TableHead>التاريخ</TableHead>
                        <TableHead>الحالة</TableHead>
                        <TableHead>التسجيل</TableHead>
                        <TableHead>الحضور</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.liveSessions.map((session) => (
                        <TableRow key={session.id}>
                          <TableCell>{session.course.title}</TableCell>
                          <TableCell>{formatDate(session.scheduledAt)}</TableCell>
                          <TableCell><StatusBadge status={session.status} domain="live" /></TableCell>
                          <TableCell>{session.hasRecording ? <Badge tone="success">متوفر</Badge> : '—'}</TableCell>
                          <TableCell>
                            {session.attendance ? (
                              <span className="muted">
                                {formatDate(session.attendance.joinedAt)}
                                {session.attendance.leftAt ? ` — ${formatDate(session.attendance.leftAt)}` : ''}
                              </span>
                            ) : (
                              <Badge tone="danger">لم يحضر</Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="log">
            <Card title="سجل النشاط" subtitle="آخر الأحداث المرتبطة بالطالب">
              {profile.activity.length === 0 ? (
                <Empty>لا يوجد نشاط مسجّل.</Empty>
              ) : (
                <ol className="m-0 list-none p-0" aria-label="أحداث نشاط الطالب">
                  {profile.activity.map((item, index) => {
                    const Icon = item.type === 'ATTEMPT' ? ClipboardCheck
                      : item.type === 'SUBMISSION' ? ClipboardList
                        : item.type === 'ATTENDANCE' ? CalendarCheck2
                          : item.type === 'PROGRESS' ? TrendingUp : BookOpen;
                    return (
                      <li key={`${item.type}-${index}`} className="group relative flex min-w-0 gap-3 pb-6 last:pb-0 sm:gap-4">
                        <span aria-hidden="true" className="absolute bottom-0 start-5 top-11 w-px bg-border group-last:hidden" />
                        <span className="relative grid size-10 shrink-0 place-items-center rounded-md bg-secondary text-primary">
                          <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                            <Badge tone="neutral">{ACTIVITY_LABELS[item.type] ?? item.type}</Badge>
                            <time dateTime={item.at} className="text-xs leading-relaxed text-muted-foreground">
                              <bdi>{formatDate(item.at)}</bdi>
                            </time>
                          </div>
                          <p className="mb-0 mt-2 text-sm leading-relaxed wrap-anywhere">{item.label}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <ErrorState message={error ?? 'تعذر تحميل الملف.'} onRetry={() => void load()} />
      )}
    </div>
  );
}
