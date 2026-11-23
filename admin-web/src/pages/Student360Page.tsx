import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, formatDate } from '../api/client';
import { useSchoolOptions } from '../api/hooks';
import type { AccessDenialReason, Member, Paginated, StudentProfile } from '../api/types';
import { ROLE_LABELS } from '../components/Layout';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBanner,
  errorText,
  Field,
  NativeSelect,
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

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'نشط',
  INACTIVE: 'غير نشط',
  PENDING: 'قيد الانتظار',
  ACTIVE_LICENSE: 'ساري',
  EXPIRED: 'منتهي',
  SUBMITTED: 'مُسلَّم',
  GRADED: 'مُقيَّم',
  RETURNED: 'مُعاد',
  SCHEDULED: 'مجدول',
  LIVE: 'مباشر',
  ENDED: 'منتهي',
  CANCELLED: 'ملغي',
};

const ACCESS_LABELS: Record<AccessDenialReason, string> = {
  NO_LICENSE: 'لا يوجد ترخيص',
  OVER_CAPACITY: 'تجاوز عدد المقاعد',
  NOT_ASSIGNED: 'غير مُسند للطالب',
};

const ACTIVITY_LABELS: Record<string, string> = {
  ATTEMPT: 'اختبار',
  SUBMISSION: 'تسليم',
  ATTENDANCE: 'حضور لايف',
  PROGRESS: 'تقدّم',
};

function label(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

export function Student360Page({
  schoolId,
  onSchoolChange,
  initialMembershipId,
  onStudentChange,
}: {
  schoolId: string;
  onSchoolChange: (id: string) => void;
  initialMembershipId?: string;
  onStudentChange?: (id: string) => void;
}) {
  const { schools } = useSchoolOptions();
  const [students, setStudents] = useState<Member[]>([]);
  const [membershipId, setMembershipId] = useState(initialMembershipId ?? '');
  const [query, setQuery] = useState('');
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialMembershipId) setMembershipId(initialMembershipId);
  }, [initialMembershipId]);

  useEffect(() => {
    if (!schoolId) {
      setStudents([]);
      return;
    }
    const params = new URLSearchParams({ role: 'STUDENT', pageSize: '100' });
    api<Paginated<Member>>(`/schools/${schoolId}/members?${params.toString()}`)
      .then((result) => setStudents(result.items))
      .catch(() => setStudents([]));
  }, [schoolId]);

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (student) =>
        student.user.name.toLowerCase().includes(q) ||
        student.user.email.toLowerCase().includes(q) ||
        (student.studentCode ?? '').toLowerCase().includes(q),
    );
  }, [students, query]);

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

  const chooseStudent = (id: string) => {
    setMembershipId(id);
    onStudentChange?.(id);
  };

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>ملف الطالب 360</h1>
          <p className="muted">نظرة شاملة على الهوية والوصول والتقدّم والتسليمات والنشاط.</p>
        </div>
      </div>

      <div className="filter-bar">
        <Field label="المدرسة">
          <NativeSelect
            value={schoolId}
            onChange={(event) => {
              onSchoolChange(event.target.value);
              setMembershipId('');
              onStudentChange?.('');
            }}
          >
            <option value="">اختر مدرسة</option>
            {schools.map((school) => (
              <option key={school.id} value={school.id}>{school.name}</option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="الطالب">
          <NativeSelect
            value={membershipId}
            onChange={(event) => chooseStudent(event.target.value)}
            disabled={!schoolId}
          >
            <option value="">اختر طالباً</option>
            {(query ? filteredStudents : students).map((student) => (
              <option key={student.id} value={student.id}>
                {student.user.name} · {student.studentCode ?? '—'}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="بحث بالاسم أو الرمز">
          <input
            className="h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ابحث..."
          />
        </Field>
        {membershipId && (
          <Button type="button" variant="ghost" onClick={load} disabled={loading}>
            تحديث
          </Button>
        )}
      </div>

      <ErrorBanner error={error} />

      {!schoolId || !membershipId ? (
        <Empty>اختر مدرسة ثم طالباً لعرض ملفه الشامل.</Empty>
      ) : loading && !profile ? (
        <Empty>جارٍ تحميل الملف...</Empty>
      ) : profile ? (
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">نظرة عامة</TabsTrigger>
            <TabsTrigger value="courses">الدورات والتقدّم</TabsTrigger>
            <TabsTrigger value="activity">التسليمات واللايف</TabsTrigger>
            <TabsTrigger value="log">سجل النشاط</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4">
            <Card title="الهوية والدخول" subtitle="بيانات الطالب ورمز دخوله">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Info label="الاسم" value={profile.identity.name} />
                <Info label="الإيميل" value={profile.identity.email} dir="ltr" />
                <Info label="رمز الدخول" value={profile.identity.studentCode ?? '—'} dir="ltr" />
                <Info label="المدرسة" value={profile.identity.school.name} />
                <Info label="الصف" value={profile.identity.classGroup?.name ?? '—'} />
                <Info label="الحالة" value={label(profile.identity.status)} />
                <Info label="تاريخ الانضمام" value={formatDate(profile.identity.joinedAt)} />
                <Info label="الدور" value={ROLE_LABELS.STUDENT} />
              </div>
            </Card>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard label="دورات مُسندة" value={profile.summary.assignedCourses} />
              <StatCard label="دورات متاحة" value={profile.summary.accessibleCourses} />
              <StatCard label="متوسط التقدّم" value={`${profile.summary.averageProgress}%`} />
              <StatCard label="محاولات الاختبارات" value={profile.summary.quizAttempts} />
              <StatCard label="تسليمات" value={profile.summary.submissions} />
              <StatCard label="جلسات حضرها" value={profile.summary.attendedSessions} />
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
                            <small className="muted block">{label(course.courseStatus)}</small>
                          </TableCell>
                          <TableCell>
                            {course.assignment ? (
                              <Badge tone={course.assignment.target === 'CLASS' ? 'info' : 'success'}>
                                {course.assignment.target === 'CLASS'
                                  ? `صف: ${course.assignment.className ?? '—'}`
                                  : 'مباشر'}
                              </Badge>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                          <TableCell>
                            {course.license ? (
                              <div className="flex flex-col gap-1">
                                <Badge tone={course.license.status === 'ACTIVE' ? 'success' : 'warning'}>
                                  {label(course.license.status)}
                                </Badge>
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
                            />
                          </TableCell>
                          <TableCell dir="ltr">
                            {course.quiz.attempts} · {course.quiz.correct} · {course.quiz.averageScore}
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
                          <TableCell><Badge tone={submission.status === 'GRADED' ? 'success' : 'info'}>{label(submission.status)}</Badge></TableCell>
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

            <Card title="جلسات اللايف" subtitle="الجلسات المرتبطة بدورات الطالب وحضوره الفعلي">
              {profile.liveSessions.length === 0 ? (
                <Empty>لا توجد جلسات لايف مرتبطة.</Empty>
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
                          <TableCell><Badge tone={session.status === 'ENDED' ? 'neutral' : 'info'}>{label(session.status)}</Badge></TableCell>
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
                <div className="list">
                  {profile.activity.map((item, index) => (
                    <div key={`${item.type}-${index}`} className="list-item">
                      <Badge tone="info">{ACTIVITY_LABELS[item.type] ?? item.type}</Badge>
                      <span className="flex-1">{item.label}</span>
                      <span className="muted text-xs">{formatDate(item.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <Empty>تعذر تحميل الملف.</Empty>
      )}
    </div>
  );
}

function Info({ label, value, dir }: { label: string; value: string; dir?: 'ltr' }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-3">
      <small className="muted block">{label}</small>
      <strong className="block text-sm" dir={dir}>{value}</strong>
    </div>
  );
}
