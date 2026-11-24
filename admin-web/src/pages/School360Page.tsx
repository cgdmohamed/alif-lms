import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Armchair,
  Banknote,
  BookOpen,
  KeyRound,
  Pencil,
  ReceiptText,
  RefreshCw,
  UserCog,
  UsersRound,
  Wallet,
} from 'lucide-react';
import { api, formatDate, formatSar } from '../api/client';
import type { LiveDeliveryMode, Member, Paginated, School, SchoolProfile } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { ROLE_LABELS } from '../components/Layout';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBanner,
  errorText,
  Field,
  Input,
  Modal,
  NativeSelect,
  PageBack,
  Pagination,
  ProgressBar,
  StatCard,
  SuccessBanner,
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

const MODE_LABELS: Record<LiveDeliveryMode, string> = {
  PLATFORM_ONLY: 'مدرسو المنصة فقط',
  SCHOOL_ONLY: 'معلمو المدرسة فقط',
  BOTH: 'كلاهما',
};

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'نشط',
  INACTIVE: 'غير نشط',
  PENDING: 'قيد الانتظار',
  EXPIRED: 'منتهي',
  SUSPENDED: 'موقوف',
  SUBMITTED: 'مُسلَّم',
  GRADED: 'مُقيَّم',
  RETURNED: 'مُعاد',
  SCHEDULED: 'مجدول',
  LIVE: 'مباشر',
  ENDED: 'منتهي',
  CANCELLED: 'ملغي',
  DRAFT: 'مسودة',
  AWAITING_TRANSFER: 'بانتظار التحويل',
  PARTIAL: 'جزئي',
  PAID: 'مدفوع',
  VOID: 'ملغي',
  CLASS: 'صف',
  STUDENT: 'طالب',
};

function label(value: string): string {
  return STATUS_LABELS[value] ?? value;
}

function emptyMemberPage(pageSize: number): Paginated<Member> {
  return { items: [], total: 0, page: 1, pageSize, totalPages: 1 };
}

function MemberRows({
  items,
  students,
  onStudent,
}: {
  items: Member[];
  students: boolean;
  onStudent?: (membershipId: string) => void;
}) {
  return (
    <div className="table-wrap">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>الاسم</TableHead>
            <TableHead>الدور</TableHead>
            {students && <TableHead>الصف</TableHead>}
            {students && <TableHead>رمز الدخول</TableHead>}
            <TableHead>الحالة</TableHead>
            <TableHead>الانضمام</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((member) => (
            <TableRow key={member.id}>
              <TableCell>
                {students && onStudent ? (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => onStudent(member.id)}
                  >
                    {member.user.name}
                  </Button>
                ) : (
                  <strong>{member.user.name}</strong>
                )}
                <small className="muted block" dir="ltr">{member.user.email}</small>
              </TableCell>
              <TableCell><Badge tone="info">{ROLE_LABELS[member.role] ?? member.role}</Badge></TableCell>
              {students && <TableCell>{member.classGroup?.name ?? '—'}</TableCell>}
              {students && <TableCell dir="ltr">{member.studentCode ?? '—'}</TableCell>}
              <TableCell><Badge tone={member.status === 'ACTIVE' ? 'success' : 'neutral'}>{label(member.status)}</Badge></TableCell>
              <TableCell>{formatDate(member.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

type SchoolForm = {
  name: string;
  vatNumber: string;
  address: string;
  liveDeliveryMode: LiveDeliveryMode;
};

const EMPTY_FORM: SchoolForm = {
  name: '',
  vatNumber: '',
  address: '',
  liveDeliveryMode: 'BOTH',
};

export function School360Page({
  schoolId,
  backLabel,
  onBack,
  onStudent,
  onNameChange,
}: {
  schoolId: string;
  backLabel: string;
  onBack: () => void;
  onStudent: (schoolId: string, membershipId: string) => void;
  onNameChange: (schoolId: string, name: string) => void;
}) {
  const { me } = useAuth();
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [form, setForm] = useState<SchoolForm>(EMPTY_FORM);
  const [memberPageSize, setMemberPageSize] = useState(10);
  const [studentPage, setStudentPage] = useState(1);
  const [staffPage, setStaffPage] = useState(1);
  const [studentResult, setStudentResult] = useState<Paginated<Member>>(emptyMemberPage(10));
  const [staffResult, setStaffResult] = useState<Paginated<Member>>(emptyMemberPage(10));
  const [memberError, setMemberError] = useState<string | null>(null);

  const canEdit =
    me?.globalRole === 'PLATFORM_OWNER' ||
    Boolean(me?.memberships.some((m) => m.schoolId === schoolId && m.role === 'SCHOOL_ADMIN'));

  const load = useCallback(async () => {
    if (!schoolId) {
      setProfile(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setProfile(await api<SchoolProfile>(`/schools/${schoolId}/profiles/school`));
    } catch (err: unknown) {
      setProfile(null);
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMembers = useCallback(async () => {
    if (!schoolId) {
      setStudentResult(emptyMemberPage(memberPageSize));
      setStaffResult(emptyMemberPage(memberPageSize));
      setMemberError(null);
      return;
    }
    try {
      const [students, staff] = await Promise.all([
        api<Paginated<Member>>(
          `/schools/${schoolId}/members?role=STUDENT&page=${studentPage}&pageSize=${memberPageSize}`,
        ),
        api<Paginated<Member>>(
          `/schools/${schoolId}/members?role=STAFF&page=${staffPage}&pageSize=${memberPageSize}`,
        ),
      ]);
      setStudentResult(students);
      setStaffResult(staff);
      setMemberError(null);
    } catch (err: unknown) {
      setMemberError(errorText(err));
    }
  }, [schoolId, studentPage, staffPage, memberPageSize]);

  useEffect(() => {
    setStudentPage(1);
    setStaffPage(1);
  }, [schoolId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const changeMemberPageSize = (size: number) => {
    setMemberPageSize(size);
    setStudentPage(1);
    setStaffPage(1);
  };

  const openEdit = () => {
    if (!profile) return;
    setForm({
      name: profile.school.name,
      vatNumber: profile.school.vatNumber ?? '',
      address: profile.school.address ?? '',
      liveDeliveryMode: profile.school.liveDeliveryMode,
    });
    setNotice(null);
    setShowEdit(true);
  };

  const set = <K extends keyof SchoolForm>(key: K, value: SchoolForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const updated = await api<School>(`/schools/${schoolId}`, {
        method: 'PATCH',
        body: {
          name: form.name,
          vatNumber: form.vatNumber,
          address: form.address,
          liveDeliveryMode: form.liveDeliveryMode,
        },
      });
      setShowEdit(false);
      onNameChange(schoolId, updated.name);
      setNotice('تم حفظ بيانات المدرسة');
      await load();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-stack">
      <div>
        <PageBack label={backLabel} onClick={onBack} />
        <div className="page-title">
          <div>
            <h1>{profile?.school.name ?? 'المدرسة'}</h1>
            <p className="muted">
              نظرة شاملة على الأعضاء والتراخيص والفوترة واللقاءات والنشاط.
            </p>
          </div>
          <div className="row">
            {canEdit && profile && (
              <Button type="button" variant="outline" onClick={openEdit}>
                <Pencil className="size-4" aria-hidden />
                تعديل بيانات المدرسة
              </Button>
            )}
            {schoolId && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  void load();
                  void loadMembers();
                }}
                disabled={loading}
              >
                <RefreshCw className="size-4" aria-hidden />
                تحديث
              </Button>
            )}
          </div>
        </div>
      </div>

      <ErrorBanner error={error ?? memberError} />
      <SuccessBanner message={notice} />

      {!schoolId ? (
        <Empty>اختر مدرسة لعرض ملفها الشامل.</Empty>
      ) : loading && !profile ? (
        <Empty>جارٍ تحميل الملف...</Empty>
      ) : profile ? (
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">نظرة عامة</TabsTrigger>
            <TabsTrigger value="staff">الفريق المدرسي</TabsTrigger>
            <TabsTrigger value="members">الطلاب والصفوف</TabsTrigger>
            <TabsTrigger value="licenses">التراخيص والإسناد</TabsTrigger>
            <TabsTrigger value="billing">الفوترة</TabsTrigger>
            <TabsTrigger value="live">اللقاءات والنشاط</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4">
            <Card title="بيانات المدرسة" subtitle="معلومات المستأجر وإعداداته">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Info label="الاسم" value={profile.school.name} />
                <Info label="الكود" value={profile.school.code} dir="ltr" />
                <Info label="الرقم الضريبي" value={profile.school.vatNumber ?? '—'} dir="ltr" />
                <Info label="العنوان" value={profile.school.address ?? '—'} />
                <Info label="نمط اللقاءات" value={MODE_LABELS[profile.school.liveDeliveryMode]} />
                <Info label="الحالة" value={label(profile.school.status)} />
                <Info label="تاريخ الإنشاء" value={formatDate(profile.school.createdAt)} />
              </div>
            </Card>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              <StatCard label="الطلاب" value={profile.stats.students} hint={`${profile.stats.activeStudents} نشط`} icon={<UsersRound className="size-4" aria-hidden />} />
              <StatCard label="الفريق" value={profile.stats.staff} icon={<UserCog className="size-4" aria-hidden />} />
              <StatCard label="الصفوف" value={profile.stats.classes} icon={<BookOpen className="size-4" aria-hidden />} />
              <StatCard label="تراخيص سارية" value={profile.stats.activeLicenses} icon={<KeyRound className="size-4" aria-hidden />} />
              <StatCard label="المقاعد المستخدمة" value={`${profile.stats.seatsUsed}/${profile.stats.seats}`} icon={<Armchair className="size-4" aria-hidden />} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="إجمالي المفوتر" value={formatSar(profile.stats.totalInvoicedHalalas)} icon={<ReceiptText className="size-4" aria-hidden />} />
              <StatCard label="المدفوع" value={formatSar(profile.stats.totalPaidHalalas)} icon={<Wallet className="size-4" aria-hidden />} />
              <StatCard label="المتبقي" value={formatSar(profile.stats.outstandingHalalas)} icon={<Banknote className="size-4" aria-hidden />} />
            </div>
          </TabsContent>

          <TabsContent value="staff" className="space-y-4">
            <Card title="الفريق المدرسي" subtitle="مديرو المدرسة ومعلموها">
              {staffResult.items.length === 0 ? (
                <Empty>لا يوجد أعضاء في الفريق المدرسي.</Empty>
              ) : (
                <MemberRows items={staffResult.items} students={false} />
              )}
              <Pagination
                page={staffResult.page}
                pageSize={staffResult.pageSize}
                total={staffResult.total}
                totalPages={staffResult.totalPages}
                onPageChange={setStaffPage}
                onPageSizeChange={changeMemberPageSize}
              />
            </Card>
          </TabsContent>

          <TabsContent value="members" className="space-y-4">
            <Card title="الطلاب" subtitle="يُفتح ملف الطالب بالضغط على اسمه">
              {studentResult.items.length === 0 ? (
                <Empty>لا يوجد طلاب.</Empty>
              ) : (
                <MemberRows
                  items={studentResult.items}
                  students
                  onStudent={(membershipId) => onStudent(schoolId, membershipId)}
                />
              )}
              <Pagination
                page={studentResult.page}
                pageSize={studentResult.pageSize}
                total={studentResult.total}
                totalPages={studentResult.totalPages}
                onPageChange={setStudentPage}
                onPageSizeChange={changeMemberPageSize}
              />
            </Card>

            <Card title="الصفوف" subtitle="عدد الطلاب النشطاء في كل صف">
              {profile.classes.length === 0 ? (
                <Empty>لا توجد صفوف.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader><TableRow><TableHead>الصف</TableHead><TableHead>المرحلة</TableHead><TableHead>الطلاب</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {profile.classes.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell>{item.name}</TableCell>
                          <TableCell>{item.grade ?? '—'}</TableCell>
                          <TableCell dir="ltr">{item.studentCount}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="licenses" className="space-y-4">
            <Card title="التراخيص والمقاعد" subtitle="حالة الترخيص واستخدام المقاعد لكل دورة">
              {profile.licenses.length === 0 ? (
                <Empty>لا توجد تراخيص.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الدورة</TableHead>
                        <TableHead>الحالة</TableHead>
                        <TableHead>المقاعد</TableHead>
                        <TableHead>الاستخدام</TableHead>
                        <TableHead>الانتهاء</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.licenses.map((license) => (
                        <TableRow key={license.id}>
                          <TableCell>{license.course.title}</TableCell>
                          <TableCell><Badge tone={license.status === 'ACTIVE' ? 'success' : 'warning'}>{label(license.status)}</Badge></TableCell>
                          <TableCell dir="ltr">{license.seats}</TableCell>
                          <TableCell className="min-w-40"><ProgressBar value={license.seats ? (license.used / license.seats) * 100 : 0} /></TableCell>
                          <TableCell>{formatDate(license.expiresAt)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>

            <Card title="الإسنادات" subtitle="إسنادات الدورات للصفوف أو للطلاب مباشرة">
              {profile.assignments.length === 0 ? (
                <Empty>لا توجد إسنادات.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الدورة</TableHead>
                        <TableHead>النوع</TableHead>
                        <TableHead>الهدف</TableHead>
                        <TableHead>موعد التسليم</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.assignments.map((assignment) => (
                        <TableRow key={assignment.id}>
                          <TableCell>{assignment.course.title}</TableCell>
                          <TableCell><Badge tone={assignment.target === 'CLASS' ? 'info' : 'success'}>{label(assignment.target)}</Badge></TableCell>
                          <TableCell>{assignment.className ?? assignment.studentName ?? '—'}</TableCell>
                          <TableCell>{formatDate(assignment.dueAt ?? undefined)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="billing">
            <Card title="الفواتير" subtitle="المبالغ بالريال السعودي مع ضريبة القيمة المضافة 15%">
              {profile.billing.invoices.length === 0 ? (
                <Empty>لا توجد فواتير.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الرقم</TableHead>
                        <TableHead>الحالة</TableHead>
                        <TableHead>الإجمالي</TableHead>
                        <TableHead>الضريبة</TableHead>
                        <TableHead>المدفوع</TableHead>
                        <TableHead>المتبقي</TableHead>
                        <TableHead>التاريخ</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.billing.invoices.map((invoice) => (
                        <TableRow key={invoice.id}>
                          <TableCell dir="ltr">{invoice.number}</TableCell>
                          <TableCell><Badge tone={invoice.status === 'PAID' ? 'success' : invoice.status === 'VOID' ? 'danger' : 'warning'}>{label(invoice.status)}</Badge></TableCell>
                          <TableCell dir="ltr">{formatSar(invoice.totalHalalas)}</TableCell>
                          <TableCell dir="ltr">{formatSar(invoice.vatAmountHalalas)}</TableCell>
                          <TableCell dir="ltr">{formatSar(invoice.paidAmountHalalas)}</TableCell>
                          <TableCell dir="ltr">{formatSar(invoice.totalHalalas - invoice.paidAmountHalalas)}</TableCell>
                          <TableCell>{formatDate(invoice.issuedAt ?? invoice.createdAt)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="live" className="space-y-4">
            <Card title="اللقاءات" subtitle="اللقاءات المجدولة والسابقة وعدد الحضور">
              {profile.liveSessions.length === 0 ? (
                <Empty>لا توجد لقاءات.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الدورة</TableHead>
                        <TableHead>التاريخ</TableHead>
                        <TableHead>الحالة</TableHead>
                        <TableHead>الحضور</TableHead>
                        <TableHead>التسجيل</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.liveSessions.map((session) => (
                        <TableRow key={session.id}>
                          <TableCell>{session.course.title}</TableCell>
                          <TableCell>{formatDate(session.scheduledAt)}</TableCell>
                          <TableCell><Badge tone={session.status === 'LIVE' ? 'success' : session.status === 'ENDED' ? 'neutral' : 'info'}>{label(session.status)}</Badge></TableCell>
                          <TableCell dir="ltr">{session._count.attendance}</TableCell>
                          <TableCell>{session.hasRecording ? <Badge tone="success">متوفر</Badge> : '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>

            <Card title="سجل النشاط" subtitle="آخر الإجراءات المسجّلة على مستوى المدرسة">
              {profile.activity.length === 0 ? (
                <Empty>لا يوجد نشاط مسجّل.</Empty>
              ) : (
                <div className="list">
                  {profile.activity.map((item) => (
                    <div key={item.id} className="list-item">
                      <Badge tone="info">{item.action}</Badge>
                      <span className="flex-1">{item.targetType} — {item.actorName}</span>
                      <span className="muted text-xs">{formatDate(item.createdAt)}</span>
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

      {showEdit && profile && (
        <Modal title="تعديل بيانات المدرسة" onClose={() => setShowEdit(false)}>
          <form className="form-grid" onSubmit={(event) => void save(event)}>
            <Field label="اسم المدرسة">
              <Input
                required
                minLength={2}
                maxLength={120}
                value={form.name}
                onChange={(event) => set('name', event.target.value)}
              />
            </Field>
            <Field label="كود المدرسة" hint="لا يمكن تغيير الكود">
              <Input dir="ltr" value={profile.school.code} disabled />
            </Field>
            <Field label="الرقم الضريبي (اختياري)">
              <Input dir="ltr" maxLength={30} value={form.vatNumber} onChange={(event) => set('vatNumber', event.target.value)} />
            </Field>
            <Field label="العنوان (اختياري)">
              <Input maxLength={300} value={form.address} onChange={(event) => set('address', event.target.value)} />
            </Field>
            <Field label="نمط تسليم اللقاءات">
              <NativeSelect
                value={form.liveDeliveryMode}
                onChange={(event) => set('liveDeliveryMode', event.target.value as LiveDeliveryMode)}
              >
                {(Object.keys(MODE_LABELS) as LiveDeliveryMode[]).map((mode) => (
                  <option key={mode} value={mode}>
                    {MODE_LABELS[mode]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowEdit(false)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'جارٍ الحفظ...' : 'حفظ'}
              </Button>
            </div>
          </form>
        </Modal>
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
