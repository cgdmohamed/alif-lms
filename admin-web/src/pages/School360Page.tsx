import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity as ActivityIcon,
  Armchair,
  BookOpen,
  ClipboardList,
  FileText,
  KeyRound,
  LogIn,
  Megaphone,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  School as SchoolIcon,
  Settings2,
  UserCog,
  UsersRound,
  Video,
} from 'lucide-react';
import { api, formatDate, formatSar } from '../api/client';
import type {
  LiveDeliveryMode,
  Member,
  MembershipRole,
  Paginated,
  School,
  SchoolProfile,
  TrainerSearchHit,
  UpdateMemberInput,
  UpdatedMember,
} from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { MetricBars } from '../components/MetricBars';
import { ActivityTimeline } from '../components/ActivityTimeline';
import { ComplimentaryCourseDialog, type ComplimentaryCourseAction } from '../components/ComplimentaryCourseDialog';
import { ROLE_LABELS, type PageActionProps } from '../components/Layout';
import { SchoolOperations } from '../components/SchoolOperations';
import { CourseRunsPage } from './CourseRunsPage';
import { MembersPage } from './MembersPage';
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
  SegmentedToggle,
  PageBack,
  Pagination,
  ProgressBar,
  RadioGroup,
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
import { ErrorState, LoadingState, PageHeader, PageSection } from '../components/system';
import { StatusBadge } from '../components/StatusBadge';
import { auditActionLabel, auditTargetLabel } from '../i18n/audit';

const MODE_LABELS: Record<LiveDeliveryMode, string> = {
  PLATFORM_ONLY: 'مدرسو المنصة فقط',
  SCHOOL_ONLY: 'معلمو المدرسة فقط',
  BOTH: 'كلاهما',
};

function schoolActivityIcon(action: string) {
  if (action === 'USER_LOGGED_IN') return LogIn;
  if (/^(INVOICE|OFFER|INSTALLMENT|PAYMENT|CONTRACT)/.test(action)) return ReceiptText;
  if (action.startsWith('LICENSE')) return KeyRound;
  if (action.startsWith('LIVE')) return Video;
  if (action.startsWith('ANNOUNCEMENT')) return Megaphone;
  if (action.startsWith('ASSIGNMENT')) return ClipboardList;
  if (/^SCHOOL_(DOCUMENT|NOTE)/.test(action)) return FileText;
  if (action.startsWith('SCHOOL')) return SchoolIcon;
  if (/^(MEMBER|STAFF|STUDENT|CLASS|COURSE_RUN)/.test(action)) return UsersRound;
  if (action.startsWith('COURSE')) return BookOpen;
  if (action.startsWith('USER')) return UserCog;
  return ActivityIcon;
}

function emptyMemberPage(pageSize: number): Paginated<Member> {
  return { items: [], total: 0, page: 1, pageSize, totalPages: 1 };
}

function MemberRows({
  items,
  students,
  onStudent,
  onEditStaff,
  onToggleStaff,
  primaryAdminId,
}: {
  items: Member[];
  students: boolean;
  onStudent?: (membershipId: string) => void;
  onEditStaff?: (member: Member) => void;
  onToggleStaff?: (member: Member) => void;
  /** The primary admin is replaced, never deactivated. */
  primaryAdminId?: string | null;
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
            {onEditStaff && <TableHead>تعديل</TableHead>}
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
              <TableCell><StatusBadge status={member.status} domain="member" /></TableCell>
              <TableCell>{formatDate(member.createdAt)}</TableCell>
              {onEditStaff && (
                <TableCell>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onEditStaff(member)}
                  >
                    <Pencil className="size-4" aria-hidden />
                    تعديل
                  </Button>
                  {onToggleStaff && member.id !== primaryAdminId ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onToggleStaff(member)}
                    >
                      {member.status === 'ACTIVE' ? 'إيقاف' : 'تفعيل'}
                    </Button>
                  ) : null}
                </TableCell>
              )}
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
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  liveDeliveryMode: LiveDeliveryMode;
};

const EMPTY_FORM: SchoolForm = {
  name: '',
  vatNumber: '',
  address: '',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  liveDeliveryMode: 'BOTH',
};

export function School360Page({
  schoolId,
  backLabel,
  onBack,
  onStudent,
  onNameChange,
  initialTab = 'overview',
  initialStaff,
  initialAction,
  onActionConsumed,
}: {
  schoolId: string;
  backLabel: string;
  onBack: () => void;
  onStudent: (schoolId: string, membershipId: string) => void;
  onNameChange: (schoolId: string, name: string) => void;
  initialTab?: string;
  /** Trainer search result: open their staff edit modal as soon as the view mounts. */
  initialStaff?: TrainerSearchHit;
} & PageActionProps) {
  const { me, refreshMe } = useAuth();
  const canEdit =
    me?.globalRole === 'PLATFORM_OWNER' ||
    Boolean(me?.memberships.some((m) => m.schoolId === schoolId && m.role === 'SCHOOL_ADMIN'));
  const canManage =
    me?.globalRole === 'PLATFORM_OWNER' ||
    Boolean(me?.permissions?.includes('SCHOOL_MANAGE')) ||
    Boolean(me?.memberships.some((m) => m.schoolId === schoolId && m.role === 'SCHOOL_ADMIN'));
  // Staff, students and assignments need the owner or a member of this school; the server
  // refuses platform operations, which can still manage the school itself.
  const hasSchoolAccess =
    me?.globalRole === 'PLATFORM_OWNER' || Boolean(me?.memberships.some((m) => m.schoolId === schoolId));
  // Notes follow the school-management capability, not the profile/document edit capability.
  const canManageNotes = canManage;
  const canGrantCourses = me?.globalRole === 'PLATFORM_OWNER';
  const [courseGrantAction, setCourseGrantAction] = useState<ComplimentaryCourseAction | null>(null);
  const focusedStaff = useMemo<Member | null>(
    () =>
      initialStaff && canEdit
        ? {
            id: initialStaff.membershipId,
            role: initialStaff.role,
            status: initialStaff.status,
            createdAt: initialStaff.createdAt,
            user: {
              id: initialStaff.userId,
              name: initialStaff.name,
              email: initialStaff.email,
            },
          }
        : null,
    [initialStaff, canEdit],
  );
  const initialModal =
    initialAction === 'create-student'
      ? 'member'
      : initialAction === 'create-class'
        ? 'class'
        : initialAction === 'import-students'
          ? 'import'
          : null;
  const initialRunModal = initialAction === 'create-run';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [focusAssignments, setFocusAssignments] = useState(false);
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [form, setForm] = useState<SchoolForm>(EMPTY_FORM);
  const [editingStaff, setEditingStaff] = useState<Member | null>(focusedStaff);
  const [pendingStaff, setPendingStaff] = useState<Member | null>(null);
  const [staffForm, setStaffForm] = useState<UpdateMemberInput>(
    focusedStaff
      ? { name: focusedStaff.user.name, email: focusedStaff.user.email, password: '' }
      : {},
  );
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [newStaffForm, setNewStaffForm] = useState({
    name: '',
    email: '',
    role: 'SCHOOL_TEACHER' as MembershipRole,
    password: '',
  });
  const [memberPageSize, setMemberPageSize] = useState(10);
  const [staffPage, setStaffPage] = useState(1);
  const [staffResult, setStaffResult] = useState<Paginated<Member>>(emptyMemberPage(10));
  const [memberError, setMemberError] = useState<string | null>(null);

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
    if (!schoolId || !hasSchoolAccess) {
      setStaffResult(emptyMemberPage(memberPageSize));
      setMemberError(null);
      return;
    }
    try {
      const staff = await api<Paginated<Member>>(
        `/schools/${schoolId}/members?role=STAFF&page=${staffPage}&pageSize=${memberPageSize}`,
      );
      setStaffResult(staff);
      setMemberError(null);
    } catch (err: unknown) {
      setMemberError(errorText(err));
    }
  }, [schoolId, hasSchoolAccess, staffPage, memberPageSize]);

  useEffect(() => {
    setStaffPage(1);
  }, [schoolId]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    if (!focusAssignments || activeTab !== 'members') return;
    const frame = requestAnimationFrame(() => {
      document
        .getElementById('assignments-manager')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setFocusAssignments(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTab, focusAssignments]);

  const changeMemberPageSize = (size: number) => {
    setMemberPageSize(size);
    setStaffPage(1);
  };

  const refreshAfterMemberChange = () => {
    void load();
    void loadMembers();
  };

  const openAssignmentsManager = () => {
    setActiveTab('members');
    setFocusAssignments(true);
  };

  const openEdit = () => {
    if (!profile) return;
    setForm({
      name: profile.school.name,
      vatNumber: profile.school.vatNumber ?? '',
      address: profile.school.address ?? '',
      contactName: profile.school.contactName ?? '',
      contactPhone: profile.school.contactPhone ?? '',
      contactEmail: profile.school.contactEmail ?? '',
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
          contactName: form.contactName,
          contactPhone: form.contactPhone,
          contactEmail: form.contactEmail,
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

  const openStaffEdit = (member: Member) => {
    setStaffForm({ name: member.user.name, email: member.user.email, password: '' });
    setNotice(null);
    setError(null);
    setEditingStaff(member);
  };

  const setStaffField = <K extends keyof UpdateMemberInput>(key: K, value: string) =>
    setStaffForm((current) => ({ ...current, [key]: value }));

  const saveStaff = async (event: FormEvent) => {
    if (!editingStaff) return;
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: UpdateMemberInput = {
        name: staffForm.name?.trim(),
        email: staffForm.email?.trim(),
      };
      if (staffForm.password?.trim()) body.password = staffForm.password.trim();
      const updated = await api<UpdatedMember>(
        `/schools/${schoolId}/members/${editingStaff.id}`,
        { method: 'PATCH', body },
      );
      setEditingStaff(null);
      setNotice(
        updated.sessionsEnded
          ? `تم حفظ بيانات ${updated.name}. انتهت ${updated.sessionsEnded} جلسة للموظف.`
          : `تم حفظ بيانات ${updated.name}.`,
      );
      await loadMembers();
      await refreshMe();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleStaff = async () => {
    if (!pendingStaff) return;
    const status = pendingStaff.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusy(true);
    setError(null);
    try {
      await api(`/schools/${schoolId}/members/${pendingStaff.id}/status`, { method: 'PATCH', body: { status } });
      setNotice(status === 'ACTIVE' ? `تم تفعيل ${pendingStaff.user.name}.` : `تم إيقاف ${pendingStaff.user.name} وإنهاء جلساته.`);
      await loadMembers();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setPendingStaff(null);
      setBusy(false);
    }
  };

  const openAddStaff = () => {
    setNewStaffForm({ name: '', email: '', role: 'SCHOOL_TEACHER', password: '' });
    setNotice(null);
    setError(null);
    setShowAddStaff(true);
  };

  const saveNewStaff = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api<Member & { generatedPassword?: string }>(
        `/schools/${schoolId}/members`,
        {
          method: 'POST',
          body: {
            name: newStaffForm.name.trim(),
            email: newStaffForm.email.trim(),
            role: newStaffForm.role,
            ...(newStaffForm.password.trim() ? { password: newStaffForm.password.trim() } : {}),
          },
        },
      );
      setShowAddStaff(false);
      setStaffPage(1);
      setNotice(
        created.generatedPassword
          ? `تمت إضافة ${created.user.name} — كلمة المرور: ${created.generatedPassword}`
          : `تمت إضافة ${created.user.name}.`,
      );
      await loadMembers();
      void load();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        back={<PageBack label={backLabel} onClick={onBack} />}
        title={profile?.school.name ?? 'المدرسة'}
        description="نظرة شاملة على الأعضاء والتراخيص والفوترة واللقاءات والنشاط."
        actions={
          <>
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
          </>
        }
      />

      <ErrorBanner error={error ?? memberError} />
      <SuccessBanner message={notice} />

      {!schoolId ? (
        <Empty>اختر مدرسة لعرض ملفها الشامل.</Empty>
      ) : loading && !profile ? (
        <LoadingState label="جارٍ تحميل الملف..." />
      ) : profile ? (
        <Tabs
          value={!hasSchoolAccess && (activeTab === 'staff' || activeTab === 'members') ? 'overview' : activeTab}
          onValueChange={setActiveTab}
        >
          <TabsList>
            <TabsTrigger value="overview">نظرة عامة</TabsTrigger>
            {hasSchoolAccess && <TabsTrigger value="staff">الفريق المدرسي</TabsTrigger>}
            {hasSchoolAccess && <TabsTrigger value="members">الطلاب والصفوف</TabsTrigger>}
            <TabsTrigger value="course-runs">المجموعات التدريبية</TabsTrigger>
            <TabsTrigger value="licenses">التراخيص وإسناد الدورات</TabsTrigger>
            <TabsTrigger value="billing">الفوترة</TabsTrigger>
            <TabsTrigger value="live">اللقاءات والنشاط</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4 md:space-y-5">
            <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              <StatCard label="الطلاب" value={profile.stats.students} hint={`${profile.stats.activeStudents} نشط`} icon={<UsersRound className="size-4" aria-hidden />} />
              <StatCard label="الفريق" value={profile.stats.staff} icon={<UserCog className="size-4" aria-hidden />} />
              <StatCard label="الصفوف" value={profile.stats.classes} icon={<BookOpen className="size-4" aria-hidden />} />
              <StatCard label="تراخيص سارية" value={profile.stats.activeLicenses} icon={<KeyRound className="size-4" aria-hidden />} />
              <StatCard label="المقاعد المستخدمة" value={<bdi dir="ltr">{profile.stats.seatsUsed}/{profile.stats.seats}</bdi>} icon={<Armchair className="size-4" aria-hidden />} />
            </div>
            <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <PageSection title="بيانات المدرسة">
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[
                    { label: 'الاسم', value: profile.school.name },
                    { label: 'الحالة', value: <StatusBadge status={profile.school.status} domain="school" showIcon /> },
                    { label: 'الكود', value: <bdi dir="ltr" className="tabular-nums">{profile.school.code}</bdi> },
                    { label: 'تاريخ الإنشاء', value: <bdi>{formatDate(profile.school.createdAt)}</bdi> },
                    { label: 'الرقم الضريبي', value: <bdi dir="ltr" className="tabular-nums">{profile.school.vatNumber ?? '—'}</bdi> },
                    { label: 'نمط اللقاءات', value: MODE_LABELS[profile.school.liveDeliveryMode] },
                    { label: 'اسم جهة الاتصال', value: profile.school.contactName ?? '—' },
                    { label: 'هاتف التواصل', value: <bdi dir="ltr" className="tabular-nums">{profile.school.contactPhone ?? '—'}</bdi> },
                    { label: 'إيميل التواصل', value: <bdi dir="ltr">{profile.school.contactEmail ?? '—'}</bdi> },
                    { label: 'العنوان', value: profile.school.address ?? '—' },
                  ].map(({ label, value }) => (
                    <div key={label} className="min-w-0 space-y-1.5 rounded-lg border bg-muted/35 px-3 py-2.5">
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd className="m-0 text-sm font-semibold wrap-anywhere">{value}</dd>
                    </div>
                  ))}
                </dl>
              </PageSection>
              <PageSection title="الملخص المالي">
                <MetricBars
                  description="المبالغ بالريال السعودي."
                  items={[
                    { label: 'إجمالي المفوتر', value: profile.stats.totalInvoicedHalalas, formatted: formatSar(profile.stats.totalInvoicedHalalas) },
                    { label: 'المدفوع', value: profile.stats.totalPaidHalalas, formatted: formatSar(profile.stats.totalPaidHalalas) },
                    { label: 'المتبقي', value: profile.stats.outstandingHalalas, formatted: formatSar(profile.stats.outstandingHalalas) },
                  ]}
                />
              </PageSection>
            </div>
            <SchoolOperations
              schoolId={schoolId}
              status={profile.school.status}
              primaryAdminMembershipId={profile.school.primaryAdminMembershipId}
              documents={profile.documents}
              notes={profile.internalNotes}
              canManage={canManage}
              canManageNotes={canManageNotes}
              canEdit={canEdit}
              onChanged={refreshAfterMemberChange}
            />
          </TabsContent>

          <TabsContent value="staff" className="space-y-4">
            <Card
              title="الفريق المدرسي"
              subtitle="مديرو المدرسة ومعلموها"
              actions={
                canEdit ? (
                  <Button type="button" size="sm" onClick={openAddStaff}>
                    <Plus className="size-4" aria-hidden />
                    إضافة موظف
                  </Button>
                ) : undefined
              }
            >
              {staffResult.items.length === 0 ? (
                <Empty>لا يوجد أعضاء في الفريق المدرسي.</Empty>
              ) : (
                <MemberRows
                  items={staffResult.items}
                  students={false}
                  onEditStaff={canEdit ? openStaffEdit : undefined}
                  onToggleStaff={canEdit ? setPendingStaff : undefined}
                  primaryAdminId={profile?.school.primaryAdminMembershipId}
                />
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
            <MembersPage
              embedded
              schoolId={schoolId}
              onStudentProfile={onStudent}
              onChanged={refreshAfterMemberChange}
              initialModal={initialModal}
              onActionConsumed={onActionConsumed}
            />
          </TabsContent>

          <TabsContent value="course-runs" className="space-y-4">
            <CourseRunsPage
              embedded
              schoolId={schoolId}
              initialModal={initialRunModal}
              onChanged={refreshAfterMemberChange}
              onActionConsumed={onActionConsumed}
            />
          </TabsContent>

          <TabsContent value="licenses" className="space-y-4">
            <Card
              title="التراخيص والمقاعد"
              subtitle="حالة الترخيص واستخدام المقاعد لكل دورة"
              actions={canGrantCourses && profile.school.status === 'ACTIVE' ? (
                <Button type="button" size="sm" onClick={() => setCourseGrantAction({ kind: 'grant' })}>
                  <Plus className="size-4" aria-hidden />
                  منح دورة مجانية
                </Button>
              ) : undefined}
            >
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
                        {canGrantCourses && <TableHead>الإجراءات</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.licenses.map((license) => (
                        <TableRow key={license.id}>
                          <TableCell>
                            {license.course.title}
                            {license.complimentary && <Badge variant="outline" className="ms-2">منحة مجانية</Badge>}
                          </TableCell>
                          <TableCell><StatusBadge status={license.status} domain="license" /></TableCell>
                          <TableCell dir="ltr">{license.seats}</TableCell>
                          <TableCell className="min-w-40">
                            <ProgressBar
                              value={license.seats ? (license.used / license.seats) * 100 : 0}
                              label={`استخدام مقاعد ${license.course.title}`}
                            />
                          </TableCell>
                          <TableCell>{formatDate(license.expiresAt)}</TableCell>
                          {canGrantCourses && (
                            <TableCell>
                              {license.complimentary && license.status === 'ACTIVE' && Date.parse(license.expiresAt) > Date.now() && (
                                <div className="flex flex-wrap gap-2">
                                  <Button size="sm" variant="outline" onClick={() => setCourseGrantAction({ kind: 'extend', license })}>تمديد</Button>
                                  <Button size="sm" variant="outline" onClick={() => setCourseGrantAction({ kind: 'revoke', license })}>إلغاء المنحة</Button>
                                </div>
                              )}
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>

            <Card
              title="آخر الإسنادات"
              subtitle="أحدث 50 إسناداً. للتعديل، اختر «إدارة الإسنادات»."
              actions={hasSchoolAccess ? (
                <Button type="button" size="sm" variant="outline" onClick={openAssignmentsManager}>
                  <Settings2 className="size-4" aria-hidden />
                  إدارة الإسنادات
                </Button>
              ) : undefined}
            >
              {profile.assignments.length === 0 ? (
                <Empty>لا توجد إسنادات.</Empty>
              ) : (
                <div className="table-wrap">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>الدورة</TableHead>
                        <TableHead>النوع</TableHead>
                        <TableHead>الطالب أو الصف</TableHead>
                        <TableHead>موعد التسليم</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {profile.assignments.map((assignment) => (
                        <TableRow key={assignment.id}>
                          <TableCell>{assignment.course.title}</TableCell>
                          <TableCell><StatusBadge status={assignment.target} domain="assignmentTarget" /></TableCell>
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
                          <TableCell><StatusBadge status={invoice.status} domain="invoice" /></TableCell>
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
                          <TableCell><StatusBadge status={session.status} domain="live" /></TableCell>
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
                <ActivityTimeline
                  label="أحداث نشاط المدرسة"
                  formatDate={formatDate}
                  items={profile.activity.map((item) => ({
                    id: item.id,
                    at: item.createdAt,
                    typeLabel: auditActionLabel(item.action),
                    icon: schoolActivityIcon(item.action),
                    label: (
                      <p className="m-0">
                        {auditTargetLabel(item.targetType)}
                        <span className="text-muted-foreground"> · بواسطة </span>
                        <strong>{item.actorName}</strong>
                      </p>
                    ),
                  }))}
                />
              )}
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        <ErrorState message={error ?? 'تعذر تحميل الملف.'} onRetry={() => { void load(); void loadMembers(); }} />
      )}

      {profile && canGrantCourses && courseGrantAction && (
        <ComplimentaryCourseDialog
          schoolId={schoolId}
          licenses={profile.licenses}
          action={courseGrantAction}
          onClose={() => setCourseGrantAction(null)}
          onSaved={(message) => {
            setCourseGrantAction(null);
            setNotice(message);
            void load();
          }}
        />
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
            <Field label="رمز المدرسة" hint="لا يمكن تغيير الرمز.">
              <Input dir="ltr" value={profile.school.code} disabled />
            </Field>
            <Field label="الرقم الضريبي (اختياري)">
              <Input dir="ltr" maxLength={30} value={form.vatNumber} onChange={(event) => set('vatNumber', event.target.value)} />
            </Field>
            <Field label="العنوان (اختياري)">
              <Input maxLength={300} value={form.address} onChange={(event) => set('address', event.target.value)} />
            </Field>
            <Field label="اسم جهة الاتصال (اختياري)">
              <Input maxLength={120} value={form.contactName} onChange={(event) => set('contactName', event.target.value)} />
            </Field>
            <Field label="هاتف التواصل (اختياري)">
              <Input dir="ltr" maxLength={30} value={form.contactPhone} onChange={(event) => set('contactPhone', event.target.value)} />
            </Field>
            <Field label="إيميل التواصل (اختياري)">
              <Input type="email" dir="ltr" maxLength={160} value={form.contactEmail} onChange={(event) => set('contactEmail', event.target.value)} />
            </Field>
            <Field label="طريقة تقديم اللقاءات">
              <SegmentedToggle
                value={form.liveDeliveryMode}
                onChange={(value) => set('liveDeliveryMode', value)}
                options={(Object.keys(MODE_LABELS) as LiveDeliveryMode[]).map((mode) => ({ value: mode, label: MODE_LABELS[mode] }))}
              />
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

      {editingStaff && (
        <Modal
          title={`تعديل بيانات ${editingStaff.user.name}`}
          onClose={() => setEditingStaff(null)}
        >
          <form className="form-grid" onSubmit={(event) => void saveStaff(event)}>
            <p className="muted text-sm">
              يمكنك تعديل الاسم والبريد الإلكتروني وكلمة المرور.
            </p>
            <Field label="الاسم">
              <Input
                required
                minLength={2}
                maxLength={120}
                value={staffForm.name ?? ''}
                onChange={(event) => setStaffField('name', event.target.value)}
              />
            </Field>
            <Field label="البريد الإلكتروني">
              <Input
                required
                type="email"
                dir="ltr"
                value={staffForm.email ?? ''}
                onChange={(event) => setStaffField('email', event.target.value)}
              />
            </Field>
            <Field label="كلمة مرور جديدة (اختياري)" hint="اتركها فارغة للإبقاء على كلمة المرور الحالية">
              <Input
                type="password"
                dir="ltr"
                minLength={8}
                maxLength={72}
                value={staffForm.password ?? ''}
                onChange={(event) => setStaffField('password', event.target.value)}
              />
            </Field>
            <p className="muted text-sm">
              تغيير البريد الإلكتروني أو كلمة المرور ينهي جلسات الموظف الأخرى.
            </p>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setEditingStaff(null)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'جارٍ الحفظ...' : 'حفظ'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {pendingStaff && (
        <Modal
          title={`${pendingStaff.status === 'ACTIVE' ? 'إيقاف' : 'تفعيل'} ${pendingStaff.user.name}`}
          onClose={() => setPendingStaff(null)}
        >
          <p className="muted text-sm">
            {pendingStaff.status === 'ACTIVE'
              ? 'سيفقد هذا الحساب الوصول إلى المدرسة وتنتهي جلساته فوراً. يمكن إعادة تفعيله لاحقاً.'
              : 'سيستعيد هذا الحساب الوصول إلى المدرسة.'}
          </p>
          <div className="form-actions">
            <Button type="button" variant="ghost" onClick={() => setPendingStaff(null)}>
              إلغاء
            </Button>
            <Button type="button" disabled={busy} onClick={() => void toggleStaff()}>
              تأكيد
            </Button>
          </div>
        </Modal>
      )}

      {showAddStaff && (
        <Modal title="إضافة موظف للمدرسة" onClose={() => setShowAddStaff(false)}>
          <form className="form-grid" onSubmit={(event) => void saveNewStaff(event)}>
            <p className="muted text-sm">
              أضف مدير مدرسة أو معلماً. الطلاب يُضافون من تبويب «الطلاب والصفوف» برمز الدخول.
            </p>
            <Field label="الاسم">
              <Input
                required
                minLength={2}
                maxLength={120}
                value={newStaffForm.name}
                onChange={(event) => setNewStaffForm({ ...newStaffForm, name: event.target.value })}
              />
            </Field>
            <Field label="البريد الإلكتروني" hint="استخدم بريداً غير مرتبط بحساب طالب.">
              <Input
                required
                type="email"
                dir="ltr"
                value={newStaffForm.email}
                onChange={(event) => setNewStaffForm({ ...newStaffForm, email: event.target.value })}
              />
            </Field>
            <RadioGroup
              name="new-staff-role"
              label="الدور"
              value={newStaffForm.role}
              disabled={busy}
              onValueChange={(role) => setNewStaffForm({ ...newStaffForm, role })}
              options={[
                { value: 'SCHOOL_TEACHER' as MembershipRole, label: 'معلم' },
                { value: 'SCHOOL_ADMIN' as MembershipRole, label: 'مدير المدرسة' },
              ]}
            />
            <Field
              label="كلمة المرور (اختياري)"
              hint="اتركها فارغة لتوليد كلمة مرور تظهر بعد الإضافة."
            >
              <Input
                type="password"
                dir="ltr"
                minLength={8}
                maxLength={128}
                value={newStaffForm.password}
                onChange={(event) =>
                  setNewStaffForm({ ...newStaffForm, password: event.target.value })
                }
              />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowAddStaff(false)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'جارٍ الإضافة...' : 'إضافة'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
