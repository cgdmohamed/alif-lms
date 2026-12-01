import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Pencil, Plus, Search, Trash2, Upload, Users } from 'lucide-react';
import { api, apiDownload } from '../api/client';
import { useSchoolOptions } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import type {
  BulkMemberAction,
  BulkMembersResult,
  ChangeableRole,
  ClassGroup,
  Member,
  MembershipRole,
  MembershipStatus,
  Paginated,
  PromoteStudentsResult,
  SetMemberRoleInput,
  SetMemberStatusInput,
} from '../api/types';
import { ROLE_LABELS } from '../components/Layout';
import { AssignmentsPanel } from '../components/AssignmentsPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { Badge, Button, ErrorBanner, errorText, Field, FileDropzone, Input, Modal, NativeSelect, Pagination, SearchableSelect, SegmentedToggle, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from '../components/ui';
import { PageHeader, PageSection, EmptyState, BusyButton } from '@/components/system';

type ImportResult = { created: number; failed: number; errors: Array<{ line: number; reason: string }>; codes: Array<{ email: string; code: string }> };
type ClassFilter = { id: string; name: string };
type BulkActionKind = BulkMemberAction['action'];

const ROLES: MembershipRole[] = ['SCHOOL_ADMIN', 'SCHOOL_TEACHER', 'STUDENT'];
const CHANGEABLE_ROLES: ChangeableRole[] = ['STUDENT', 'SCHOOL_TEACHER'];
const BULK_ACTIONS: Array<{ value: BulkActionKind; label: string }> = [
  { value: 'DEACTIVATE', label: 'إيقاف' },
  { value: 'ACTIVATE', label: 'تفعيل' },
  { value: 'SET_CLASS', label: 'نقل إلى صف' },
  { value: 'SET_ROLE', label: 'تغيير الدور' },
];

export function MembersPage({
  schoolId,
  onSchoolChange = () => {},
  onStudentProfile,
  embedded = false,
  memberRole,
  onChanged,
  initialModal,
  onActionConsumed,
}: {
  schoolId: string;
  onSchoolChange?: (id: string) => void;
  onStudentProfile?: (schoolId: string, membershipId: string) => void;
  embedded?: boolean;
  memberRole?: MembershipRole;
  onChanged?: () => void;
  initialModal?: 'class' | 'member' | 'import' | null;
  onActionConsumed?: () => void;
}) {
  const { schools } = useSchoolOptions();
  const { me, session } = useAuth();
  const canManage =
    me?.globalRole === 'PLATFORM_OWNER' ||
    session?.user.globalRole === 'PLATFORM_OWNER' ||
    Boolean(me?.memberships.some((item) => item.schoolId === schoolId && item.role === 'SCHOOL_ADMIN')) ||
    Boolean(schoolId && session?.user.schoolId === schoolId && session?.user.schoolRole === 'SCHOOL_ADMIN');

  const [classPage, setClassPage] = useState(1);
  const [memberPage, setMemberPage] = useState(1);
  const [classPageSize, setClassPageSize] = useState(10);
  const [memberPageSize, setMemberPageSize] = useState(10);
  const [classResult, setClassResult] = useState<Paginated<ClassGroup>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [memberResult, setMemberResult] = useState<Paginated<Member>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [classSearchInput, setClassSearchInput] = useState('');
  const [classSearch, setClassSearch] = useState('');
  const [classFilter, setClassFilter] = useState<ClassFilter | null>(null);
  const [modal, setModal] = useState<'class' | 'member' | 'import' | 'bulk' | 'promote' | null>(null);
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [pendingClassDeletion, setPendingClassDeletion] = useState<ClassGroup | null>(null);
  const [classForm, setClassForm] = useState({ name: '', grade: '' });
  const [memberForm, setMemberForm] = useState({ email: '', name: '', role: 'STUDENT' as MembershipRole, password: '', classGroupId: '' });
  const [csv, setCsv] = useState('');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [bulkForm, setBulkForm] = useState<{
    action: BulkActionKind;
    reason: string;
    classGroupId: string;
    role: ChangeableRole;
    dryRun: boolean;
  }>({ action: 'DEACTIVATE', reason: '', classGroupId: '', role: 'STUDENT', dryRun: true });
  const [bulkResult, setBulkResult] = useState<BulkMembersResult | null>(null);
  const [promotionForm, setPromotionForm] = useState({ targetClassGroupId: '', period: '', reason: '' });
  const [promotingClass, setPromotingClass] = useState<ClassGroup | null>(null);
  const [classPromotionForm, setClassPromotionForm] = useState({ name: '', grade: '', period: '', reason: '' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roleOptions = memberRole ? [memberRole] : ROLES;
  const effectiveMemberRole = classFilter ? 'STUDENT' : memberRole;

  const load = useCallback(() => {
    if (!schoolId) {
      setClassResult({ items: [], total: 0, page: classPage, pageSize: classPageSize, totalPages: 1 });
      setMemberResult({ items: [], total: 0, page: memberPage, pageSize: memberPageSize, totalPages: 1 });
      return;
    }
    const classQuery = new URLSearchParams({ page: String(classPage), pageSize: String(classPageSize) });
    if (classSearch) classQuery.set('q', classSearch);
    const memberQuery = new URLSearchParams({ page: String(memberPage), pageSize: String(memberPageSize) });
    if (effectiveMemberRole) memberQuery.set('role', effectiveMemberRole);
    if (classFilter) memberQuery.set('classGroupId', classFilter.id);
    Promise.all([
      api<Paginated<ClassGroup>>(`/schools/${schoolId}/classes?${classQuery}`),
      api<Paginated<Member>>(`/schools/${schoolId}/members?${memberQuery}`),
    ])
      .then(([classData, memberData]) => {
        setClassResult(classData);
        setMemberResult(memberData);
        if (classPage > classData.totalPages) setClassPage(classData.totalPages || 1);
        if (memberPage > memberData.totalPages) setMemberPage(memberData.totalPages || 1);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [schoolId, classPage, classPageSize, classSearch, memberPage, memberPageSize, effectiveMemberRole, classFilter]);

  useEffect(load, [load]);

  /** Exports reuse the same filters as the two lists and never include login codes. */
  const downloadCsv = async (kind: 'classes' | 'members') => {
    if (!schoolId) return;
    const params = new URLSearchParams();
    if (kind === 'classes' && classSearch) params.set('q', classSearch);
    if (kind === 'members') {
      if (effectiveMemberRole) params.set('role', effectiveMemberRole);
      if (classFilter) params.set('classGroupId', classFilter.id);
    }
    const suffix = params.toString();
    try {
      await apiDownload(
        `/exports/schools/${encodeURIComponent(schoolId)}/${kind}.csv${suffix ? `?${suffix}` : ''}`,
        `school-${kind}.csv`,
      );
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    if (!initialModal) return;
    if (!canManage) {
      onActionConsumed?.();
      return;
    }
    setModal(initialModal);
    onActionConsumed?.();
  }, [initialModal, canManage, onActionConsumed]);

  useEffect(() => {
    setClassPage(1);
    setMemberPage(1);
    setClassSearchInput('');
    setClassSearch('');
    setClassFilter(null);
    setMemberForm((current) => ({ ...current, classGroupId: '' }));
    setSelectedMemberIds([]);
    setBulkResult(null);
  }, [schoolId]);

  useEffect(() => {
    if (!schoolId && schools.length === 1) onSchoolChange(schools[0].id);
  }, [schools, schoolId, onSchoolChange]);

  const closeModal = () => {
    setModal(null);
    setEditingClassId(null);
    setBulkResult(null);
    setError(null);
  };

  const openClassForm = (item?: ClassGroup) => {
    setEditingClassId(item?.id ?? null);
    setClassForm({ name: item?.name ?? '', grade: item?.grade ?? '' });
    setError(null);
    setModal('class');
  };

  const searchClasses = (event: FormEvent) => {
    event.preventDefault();
    setClassSearch(classSearchInput.trim());
    setClassPage(1);
  };

  const clearClassSearch = () => {
    setClassSearchInput('');
    setClassSearch('');
    setClassPage(1);
  };

  const showClassStudents = (item: ClassGroup) => {
    setClassFilter({ id: item.id, name: item.name });
    setMemberPage(1);
    document.getElementById('members-manager')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggleMemberSelection = (member: Member) => {
    if (!CHANGEABLE_ROLES.includes(member.role as ChangeableRole)) return;
    setSelectedMemberIds((current) =>
      current.includes(member.id)
        ? current.filter((id) => id !== member.id)
        : [...current, member.id],
    );
  };

  const selectAllChangeable = () => {
    const selectable = memberResult.items
      .filter((member) => CHANGEABLE_ROLES.includes(member.role as ChangeableRole))
      .map((member) => member.id);
    setSelectedMemberIds((current) =>
      selectable.every((id) => current.includes(id)) ? [] : selectable,
    );
  };

  const memberLabel = (membershipId: string) =>
    memberResult.items.find((member) => member.id === membershipId)?.user.name ?? membershipId;

  const openBulk = () => {
    if (selectedMemberIds.length === 0) {
      setError('اختر الأعضاء المطلوب تعديلهم أولاً');
      return;
    }
    setError(null);
    setNotice(null);
    setBulkResult(null);
    setModal('bulk');
  };

  const openPromotion = () => {
    if (selectedMemberIds.length === 0) {
      setError('اختر الطلاب المطلوب ترقيتهم أولاً');
      return;
    }
    setError(null);
    setNotice(null);
    setPromotionForm({ targetClassGroupId: '', period: '', reason: '' });
    setModal('promote');
  };

  const openClassPromotion = (item: ClassGroup) => {
    setError(null);
    setNotice(null);
    setPromotingClass(item);
    setClassPromotionForm({ name: item.name, grade: item.grade ?? '', period: '', reason: '' });
  };

  const changeMemberStatus = async (member: Member) => {
    const status: MembershipStatus = member.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const body: SetMemberStatusInput = {
      status,
      ...(status === 'INACTIVE' ? { reason: 'تغيير من لوحة الأعضاء' } : {}),
    };
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<{ sessionsEnded: number }>(
        `/schools/${schoolId}/members/${member.id}/status`,
        { method: 'PATCH', body },
      );
      setNotice(
        status === 'INACTIVE'
          ? `تم إيقاف ${member.user.name} وإنهاء ${result.sessionsEnded} جلسة`
          : `تم تفعيل ${member.user.name}`,
      );
      load();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const changeMemberRole = async (member: Member) => {
    const role: ChangeableRole = member.role === 'STUDENT' ? 'SCHOOL_TEACHER' : 'STUDENT';
    const body: SetMemberRoleInput = { role };
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<{ studentCode: string | null; sessionsEnded: number }>(
        `/schools/${schoolId}/members/${member.id}/role`,
        { method: 'PATCH', body },
      );
      setNotice(
        result.studentCode
          ? `تم تحويل ${member.user.name} إلى طالب — رمز الدخول: ${result.studentCode}`
          : `تم تحويل ${member.user.name} إلى معلم`,
      );
      load();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitBulk = async (event: FormEvent) => {
    event.preventDefault();
    const reason = bulkForm.reason.trim();
    if (bulkForm.action === 'DEACTIVATE' && reason.length > 0 && reason.length < 3) {
      setError('السبب يجب أن يتكون من 3 أحرف على الأقل');
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const items = selectedMemberIds.map<BulkMemberAction>((membershipId) => {
        switch (bulkForm.action) {
          case 'DEACTIVATE':
            return { action: 'DEACTIVATE', membershipId, ...(reason ? { reason } : {}) };
          case 'ACTIVATE':
            return { action: 'ACTIVATE', membershipId };
          case 'SET_CLASS':
            return {
              action: 'SET_CLASS',
              membershipId,
              classGroupId: bulkForm.classGroupId || null,
            };
          case 'SET_ROLE':
            return { action: 'SET_ROLE', membershipId, role: bulkForm.role };
        }
      });
      const result = await api<BulkMembersResult>(`/schools/${schoolId}/members/bulk`, {
        method: 'POST',
        body: { items, dryRun: bulkForm.dryRun },
      });
      setBulkResult(result);
      setNotice(
        result.dryRun
          ? `معاينة: ${result.succeeded} ناجح، ${result.failed} فاشل — لم تُجرَ أي تغييرات`
          : `تم تنفيذ ${result.succeeded} إجراء، وفشل ${result.failed} إجراء`,
      );
      if (!result.dryRun) {
        setSelectedMemberIds([]);
        load();
        onChanged?.();
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitPromotion = async (event: FormEvent) => {
    event.preventDefault();
    const period = promotionForm.period.trim();
    if (!promotionForm.targetClassGroupId || period.length < 2) {
      setError('اختر الصف الهدف وأدخل الفصل الدراسي');
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await api<PromoteStudentsResult>(`/schools/${schoolId}/members/promote`, {
        method: 'POST',
        body: {
          membershipIds: selectedMemberIds,
          targetClassGroupId: promotionForm.targetClassGroupId,
          period,
          ...(promotionForm.reason.trim() ? { reason: promotionForm.reason.trim() } : {}),
        },
      });
      setNotice(`تم ترقية ${result.promoted} طالب إلى الصف المحدد للفصل ${result.period}`);
      setSelectedMemberIds([]);
      closeModal();
      load();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submitClassPromotion = async (event: FormEvent) => {
    event.preventDefault();
    if (!promotingClass) return;
    const name = classPromotionForm.name.trim();
    const period = classPromotionForm.period.trim();
    if (!name || period.length < 2) {
      setError('أدخل اسم الصف والفصل الدراسي');
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await api(`/schools/${schoolId}/classes/${promotingClass.id}/promote`, {
        method: 'POST',
        body: {
          name,
          grade: classPromotionForm.grade.trim() || null,
          period,
          ...(classPromotionForm.reason.trim() ? { reason: classPromotionForm.reason.trim() } : {}),
        },
      });
      setNotice(`تم ترقية الصف «${promotingClass.name}» للفصل ${period}`);
      setPromotingClass(null);
      load();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (modal === 'class' && classForm.name.trim().length < 2) {
      setError('اسم الصف يجب أن يتكون من حرفين على الأقل');
      return;
    }
    setBusy(true);
    try {
      if (modal === 'class') {
        const name = classForm.name.trim();
        const grade = classForm.grade.trim() || null;
        if (editingClassId) {
          await api(`/schools/${schoolId}/classes/${editingClassId}`, {
            method: 'PATCH',
            body: { name, grade },
          });
          setNotice('تم تحديث الصف');
        } else {
          await api(`/schools/${schoolId}/classes`, {
            method: 'POST',
            body: { name, ...(grade ? { grade } : {}) },
          });
          setNotice('تم إنشاء الصف');
        }
        setClassForm({ name: '', grade: '' });
        setEditingClassId(null);
        setClassPage(1);
      } else if (modal === 'member') {
        const created = await api<Member & { generatedPassword?: string }>(`/schools/${schoolId}/members`, {
          method: 'POST',
          body: {
            email: memberForm.email,
            name: memberForm.name,
            role: memberForm.role,
            ...(memberForm.role !== 'STUDENT' && memberForm.password
              ? { password: memberForm.password }
              : {}),
            ...(memberForm.classGroupId ? { classGroupId: memberForm.classGroupId } : {}),
          },
        });
        setNotice(
          created.role === 'STUDENT' && created.studentCode
            ? `تم إنشاء الطالب — رمز الدخول: ${created.studentCode}`
            : created.generatedPassword
              ? `تم إنشاء العضو — كلمة المرور: ${created.generatedPassword}`
              : 'تمت إضافة العضو',
        );
        setMemberForm({ email: '', name: '', role: 'STUDENT', password: '', classGroupId: '' });
        setMemberPage(1);
      } else if (modal === 'import') {
        const result = await api<ImportResult>(`/schools/${schoolId}/members/import`, {
          method: 'POST',
          body: { csv },
        });
        setImportResult(result);
        setNotice(`تم استيراد ${result.created} طالب`);
        setMemberPage(1);
      }
      closeModal();
      load();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File | undefined) => {
    if (file) setCsv(await file.text());
  };

  const regenerateCode = async (member: Member) => {
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ studentCode: string }>(
        `/schools/${schoolId}/members/${member.id}/student-code`,
        { method: 'POST' },
      );
      setNotice(`رمز الدخول الجديد للطالب ${member.user.name}: ${result.studentCode}`);
      load();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const removeClass = async () => {
    if (!pendingClassDeletion) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/schools/${schoolId}/classes/${pendingClassDeletion.id}`, { method: 'DELETE' });
      setNotice(`تم حذف الصف «${pendingClassDeletion.name}»`);
      if (classFilter?.id === pendingClassDeletion.id) {
        setClassFilter(null);
        setMemberPage(1);
      }
      setPendingClassDeletion(null);
      load();
      onChanged?.();
    } catch (err) {
      setError(errorText(err));
      setPendingClassDeletion(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={embedded ? 'space-y-4' : 'page-stack'}>
      {!embedded && (
        <PageHeader
          title="الأعضاء والصفوف"
          description="أضف الطلاب والمعلمين يدوياً أو استوردهم من ملف CSV."
        />
      )}

      {!embedded && (
        <div className="filter-bar">
          <Field label="المدرسة">
            <SearchableSelect
              clearable
              label="المدرسة"
              placeholder="اختر مدرسة"
              searchPlaceholder="ابحث عن مدرسة"
              emptyMessage="لا توجد مدارس"
              value={schoolId}
              onValueChange={onSchoolChange}
              options={schools.map((school) => ({
                value: school.id,
                label: school.name,
              }))}
            />
          </Field>
        </div>
      )}

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />
      {importResult && importResult.failed > 0 && (
        <ErrorBanner
          error={`فشل ${importResult.failed} سطر: ${importResult.errors
            .map((item) => `سطر ${item.line} (${item.reason})`)
            .join('، ')}`}
        />
      )}
      {importResult && importResult.codes.length > 0 && (
        <div className="list">
          {importResult.codes.slice(0, 20).map((item) => (
            <div key={item.email} className="list-item">
              <span dir="ltr">{item.email}</span>
              <code dir="ltr">{item.code}</code>
            </div>
          ))}
        </div>
      )}

      {!schoolId ? (
        <EmptyState title="اختر مدرسة لعرض صفوفها وأعضائها." />
      ) : (
        <div className="space-y-4">
          <PageSection
            title="الصفوف"
            description={`${classResult.total} صف${classSearch ? ' · نتائج البحث' : ''}`}
            actions={
              <div className="row">
                <Button type="button" variant="outline" onClick={() => void downloadCsv('classes')}>
                  <Download className="size-4" aria-hidden />
                  تصدير CSV
                </Button>
                {canManage ? (
                  <Button type="button" onClick={() => openClassForm()}>
                    <Plus className="size-4" aria-hidden />
                    صف جديد
                  </Button>
                ) : null}
              </div>
            }
          >
            <form className="filter-bar mb-3" onSubmit={(event) => void searchClasses(event)}>
              <Field label="بحث الصفوف">
                <Input
                  placeholder="ابحث بالاسم أو المرحلة"
                  value={classSearchInput}
                  onChange={(event) => setClassSearchInput(event.target.value)}
                />
              </Field>
              <div className="row pb-1">
                <Button type="submit" variant="outline">
                  <Search className="size-4" aria-hidden />
                  بحث
                </Button>
                {classSearch && (
                  <Button type="button" variant="ghost" onClick={clearClassSearch}>
                    مسح البحث
                  </Button>
                )}
              </div>
            </form>
            {classResult.items.length === 0 ? (
              <EmptyState title={classSearch ? 'لا توجد صفوف تطابق البحث.' : 'لا توجد صفوف.'} />
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>اسم الصف</TableHead>
                      <TableHead>المرحلة</TableHead>
                      <TableHead>الطلاب</TableHead>
                      <TableHead>الإسنادات</TableHead>
                      <TableHead>إجراءات</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {classResult.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell><strong>{item.name}</strong></TableCell>
                        <TableCell>
                          {item.grade ? <Badge>{item.grade}</Badge> : <span className="muted">—</span>}
                        </TableCell>
                        <TableCell><Badge tone="info">{item.studentCount}</Badge></TableCell>
                        <TableCell><Badge tone={item.assignmentCount > 0 ? 'info' : 'neutral'}>{item.assignmentCount}</Badge></TableCell>
                        <TableCell>
                          <div className="row">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => showClassStudents(item)}
                              aria-label={`عرض طلاب ${item.name}`}
                            >
                              <Users className="size-4" aria-hidden />
                              عرض الطلاب
                            </Button>
                            {canManage && (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openClassPromotion(item)}
                                  aria-label={`ترقية ${item.name}`}
                                >
                                  ترقية
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => openClassForm(item)}
                                  aria-label={`تعديل ${item.name}`}
                                >
                                  <Pencil className="size-4" aria-hidden />
                                  تعديل
                                </Button>
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  onClick={() => setPendingClassDeletion(item)}
                                  aria-label={`حذف ${item.name}`}
                                >
                                  <Trash2 className="size-4" aria-hidden />
                                  حذف
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <Pagination
              {...classResult}
              pageSize={classPageSize}
              onPageChange={setClassPage}
              onPageSizeChange={(size) => {
                setClassPageSize(size);
                setClassPage(1);
              }}
            />
          </PageSection>

          <PageSection
            title={effectiveMemberRole === 'STUDENT' ? 'الطلاب' : 'الأعضاء'}
            description={`${memberResult.total} ${effectiveMemberRole === 'STUDENT' ? 'طالب' : 'عضو'}`}
            actions={
              <div className="row">
                <Button type="button" variant="outline" onClick={() => void downloadCsv('members')}>
                  <Download className="size-4" aria-hidden />
                  تصدير CSV
                </Button>
                {canManage ? (
                  <>
                    <Button type="button" onClick={() => setModal('member')}>
                      <Plus className="size-4" aria-hidden />
                      عضو جديد
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setModal('import')}>
                      <Upload className="size-4" aria-hidden />
                      استيراد CSV
                    </Button>
                    <Button type="button" variant="outline" onClick={openBulk}>
                      عمليات جماعية{selectedMemberIds.length > 0 ? ` (${selectedMemberIds.length})` : ''}
                    </Button>
                    <Button type="button" variant="outline" onClick={openPromotion}>
                      ترقية طلاب
                    </Button>
                  </>
                ) : null}
              </div>
            }
          >
            {classFilter && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
                <span>يُعرض طلاب الصف <strong>{classFilter.name}</strong></span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setClassFilter(null);
                    setMemberPage(1);
                  }}
                >
                  إزالة التصفية
                </Button>
              </div>
            )}
            {canManage && memberResult.items.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="muted">{selectedMemberIds.length} عضو محدد</span>
                <Button type="button" variant="ghost" size="sm" onClick={selectAllChangeable}>
                  تحديد/إلغاء كل الصف الحالي
                </Button>
              </div>
            )}
            {memberResult.items.length === 0 ? (
              <EmptyState title="لا توجد أعضاء." />
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead><span className="sr-only">تحديد</span></TableHead>
                      <TableHead>الاسم</TableHead>
                      <TableHead>الإيميل</TableHead>
                      <TableHead>رمز الدخول</TableHead>
                      <TableHead>الدور</TableHead>
                      <TableHead>الصف</TableHead>
                      <TableHead>الحالة</TableHead>
                      <TableHead>إجراءات</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {memberResult.items.map((member) => (
                      <TableRow key={member.id}>
                        <TableCell>
                          {CHANGEABLE_ROLES.includes(member.role as ChangeableRole) && (
                            <input
                              type="checkbox"
                              className="size-4 accent-primary"
                              aria-label={`تحديد ${member.user.name}`}
                              checked={selectedMemberIds.includes(member.id)}
                              onChange={() => toggleMemberSelection(member)}
                            />
                          )}
                        </TableCell>
                        <TableCell>
                          {member.role === 'STUDENT' && onStudentProfile ? (
                            <Button
                              type="button"
                              variant="link"
                              size="sm"
                              className="h-auto p-0"
                              onClick={() => onStudentProfile(schoolId, member.id)}
                            >
                              {member.user.name}
                            </Button>
                          ) : (
                            member.user.name
                          )}
                        </TableCell>
                        <TableCell dir="ltr">{member.user.email}</TableCell>
                        <TableCell>
                          {member.role === 'STUDENT' ? (
                            <div className="row">
                              <code dir="ltr">{member.studentCode ?? '—'}</code>
                              {canManage && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => void regenerateCode(member)}
                                >
                                  توليد
                                </Button>
                              )}
                            </div>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </TableCell>
                        <TableCell>{ROLE_LABELS[member.role] ?? member.role}</TableCell>
                        <TableCell>{member.classGroup?.name ?? '—'}</TableCell>
                        <TableCell><StatusBadge status={member.status} domain="member" /></TableCell>
                        <TableCell>
                          {canManage && CHANGEABLE_ROLES.includes(member.role as ChangeableRole) && (
                            <div className="row">
                              {member.role === 'STUDENT' && (
                                <Button
                                  type="button"
                                  variant={member.status === 'ACTIVE' ? 'destructive' : 'default'}
                                  size="sm"
                                  disabled={busy}
                                  onClick={() => void changeMemberStatus(member)}
                                >
                                  {member.status === 'ACTIVE' ? 'إيقاف' : 'تفعيل'}
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={() => void changeMemberRole(member)}
                              >
                                {member.role === 'STUDENT' ? 'تحويل لمعلم' : 'تحويل لطالب'}
                              </Button>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <Pagination
              {...memberResult}
              pageSize={memberPageSize}
              onPageChange={setMemberPage}
              onPageSizeChange={(size) => {
                setMemberPageSize(size);
                setMemberPage(1);
              }}
            />
          </PageSection>
        </div>
      )}

      {schoolId && (
        <div id="assignments-manager" className="scroll-mt-4">
          <AssignmentsPanel schoolId={schoolId} />
        </div>
      )}

      {modal === 'class' && (
        <Modal title={editingClassId ? 'تعديل الصف' : 'صف جديد'} onClose={closeModal}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="اسم الصف"><Input required minLength={2} value={classForm.name} onChange={(e) => setClassForm({ ...classForm, name: e.target.value })} /></Field>
            <Field label="المرحلة (اختياري)"><Input value={classForm.grade} onChange={(e) => setClassForm({ ...classForm, grade: e.target.value })} /></Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={closeModal}>إلغاء</Button>
              <BusyButton type="submit" busy={busy}>{editingClassId ? 'حفظ التعديلات' : 'حفظ'}</BusyButton>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'member' && (
        <Modal title="عضو جديد" onClose={closeModal}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="الاسم"><Input required minLength={2} value={memberForm.name} onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })} /></Field>
            <Field label="الإيميل"><Input required type="email" dir="ltr" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} /></Field>
            <Field label="الدور">
              <NativeSelect value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value as MembershipRole })}>
                {roleOptions.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="الصف">
              <SearchableSelect
                clearable
                label="الصف"
                placeholder="بدون صف"
                clearLabel="بدون صف"
                searchPlaceholder="ابحث عن صف"
                emptyMessage="لا توجد صفوف"
                value={memberForm.classGroupId}
                onValueChange={(classGroupId) =>
                  setMemberForm({ ...memberForm, classGroupId })
                }
                options={classResult.items.map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
              />
            </Field>
            {memberForm.role !== 'STUDENT' ? (
              <Field label="كلمة المرور (اختياري)" hint="تُولَّد تلقائياً وتظهر بعد الإنشاء إن تُركت فارغة">
                <Input type="password" value={memberForm.password ?? ''} onChange={(e) => setMemberForm({ ...memberForm, password: e.target.value })} />
              </Field>
            ) : (
              <Field label="رمز الدخول" hint="يُولَّد تلقائياً للطالب ويظهر في جدول الأعضاء؛ الإيميل للمراسلة فقط">
                <span className="text-sm text-muted-foreground">سيُولَّد بعد الحفظ</span>
              </Field>
            )}
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={closeModal}>إلغاء</Button>
              <BusyButton type="submit" busy={busy}>حفظ</BusyButton>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'import' && (
        <Modal title="استيراد طلاب من CSV" onClose={closeModal} wide>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="ملف CSV" hint="كل سطر: الاسم,الإيميل,اسم الصف (اختياري). تظهر رموز الدخول في جدول الأعضاء بعد الاستيراد.">
              <FileDropzone
                label="اختر ملف CSV"
                hint="ملف CSV بصيغة UTF-8"
                accept=".csv,text/csv"
                value={null}
                onChange={(file) => {
                  if (file) void readFile(file);
                }}
              />
            </Field>
            <Field label="أو الصق محتوى الملف">
              <Textarea dir="ltr" rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="احمد,ahmad@example.com,أول متوسط" />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={closeModal}>إلغاء</Button>
              <BusyButton type="submit" busy={busy} disabled={!csv.trim()}>استيراد</BusyButton>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'bulk' && (
        <Modal title={`عمليات جماعية (${selectedMemberIds.length})`} onClose={closeModal} wide>
          <form className="form-grid" onSubmit={(event) => void submitBulk(event)}>
            <Field label="الإجراء">
              <NativeSelect
                value={bulkForm.action}
                onChange={(event) => setBulkForm({ ...bulkForm, action: event.target.value as BulkActionKind })}
              >
                {BULK_ACTIONS.map((action) => (
                  <option key={action.value} value={action.value}>{action.label}</option>
                ))}
              </NativeSelect>
            </Field>
            {bulkForm.action === 'DEACTIVATE' && (
              <Field label="سبب الإيقاف (اختياري)">
                <Textarea
                  rows={2}
                  value={bulkForm.reason}
                  onChange={(event) => setBulkForm({ ...bulkForm, reason: event.target.value })}
                />
              </Field>
            )}
            {bulkForm.action === 'SET_CLASS' && (
              <Field label="الصف الهدف" hint="اتركه فارغاً لإزالة الطالب من صفه الحالي">
                <SearchableSelect
                  clearable
                  label="الصف الهدف"
                  placeholder="اختر صفاً"
                  clearLabel="بدون صف"
                  searchPlaceholder="ابحث عن صف"
                  emptyMessage="لا توجد صفوف"
                  value={bulkForm.classGroupId}
                  onValueChange={(classGroupId) => setBulkForm({ ...bulkForm, classGroupId })}
                  options={classResult.items.map((item) => ({ value: item.id, label: item.name }))}
                />
              </Field>
            )}
            {bulkForm.action === 'SET_ROLE' && (
              <Field label="الدور الجديد">
                <NativeSelect
                  value={bulkForm.role}
                  onChange={(event) => setBulkForm({ ...bulkForm, role: event.target.value as ChangeableRole })}
                >
                  {CHANGEABLE_ROLES.map((role) => (
                    <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <Field label="معاينة قبل التنفيذ" hint="تتحقق المعاينة من كل صف دون تعديل أي بيانات.">
              <SegmentedToggle
                value={bulkForm.dryRun ? 'yes' : 'no'}
                onChange={(value) => setBulkForm({ ...bulkForm, dryRun: value === 'yes' })}
                options={[
                  { value: 'yes', label: 'نعم — معاينة فقط' },
                  { value: 'no', label: 'لا — تنفيذ مباشر' },
                ]}
              />
            </Field>
            {bulkResult && (
              <div className="list">
                <div className="list-item">
                  <strong>{bulkResult.dryRun ? 'نتيجة المعاينة' : 'نتيجة التنفيذ'}</strong>
                  <span>{bulkResult.succeeded} ناجح · {bulkResult.failed} فاشل</span>
                </div>
                {bulkResult.results
                  .filter((row) => !row.ok)
                  .map((row) => (
                    <div key={row.membershipId} className="list-item text-destructive">
                      <span>{memberLabel(row.membershipId)}</span>
                      <span>{row.error ?? 'تعذر تنفيذ الإجراء'}</span>
                    </div>
                  ))}
              </div>
            )}
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={closeModal}>إلغاء</Button>
              <BusyButton type="submit" busy={busy} disabled={selectedMemberIds.length === 0}>
                {bulkForm.dryRun ? 'معاينة' : 'تنفيذ'}
              </BusyButton>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'promote' && (
        <Modal title="ترقية الطلاب" onClose={closeModal}>
          <form className="form-grid" onSubmit={(event) => void submitPromotion(event)}>
            <Field label="الطلاب المحددون">
              <div className="list max-h-40 overflow-y-auto">
                {selectedMemberIds.map((membershipId) => (
                  <div key={membershipId} className="list-item">
                    <span>{memberLabel(membershipId)}</span>
                  </div>
                ))}
              </div>
            </Field>
            <Field label="الصف الهدف">
              <SearchableSelect
                label="الصف الهدف"
                placeholder="اختر صفاً"
                searchPlaceholder="ابحث عن صف"
                emptyMessage="لا توجد صفوف"
                value={promotionForm.targetClassGroupId}
                onValueChange={(targetClassGroupId) =>
                  setPromotionForm({ ...promotionForm, targetClassGroupId })
                }
                options={classResult.items.map((item) => ({ value: item.id, label: item.name }))}
              />
            </Field>
            <Field label="الفصل الدراسي"><Input required minLength={2} value={promotionForm.period} onChange={(event) => setPromotionForm({ ...promotionForm, period: event.target.value })} /></Field>
            <Field label="السبب (اختياري)"><Textarea rows={2} value={promotionForm.reason} onChange={(event) => setPromotionForm({ ...promotionForm, reason: event.target.value })} /></Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={closeModal}>إلغاء</Button>
              <BusyButton type="submit" busy={busy}>ترقية</BusyButton>
            </div>
          </form>
        </Modal>
      )}

      {promotingClass && (
        <Modal title={`ترقية الصف «${promotingClass.name}»`} onClose={() => setPromotingClass(null)}>
          <form className="form-grid" onSubmit={(event) => void submitClassPromotion(event)}>
            <Field label="الاسم الجديد"><Input required minLength={2} value={classPromotionForm.name} onChange={(event) => setClassPromotionForm({ ...classPromotionForm, name: event.target.value })} /></Field>
            <Field label="المرحلة الجديدة" hint="اتركها فارغة لإزالة المرحلة"><Input value={classPromotionForm.grade} onChange={(event) => setClassPromotionForm({ ...classPromotionForm, grade: event.target.value })} /></Field>
            <Field label="الفصل الدراسي"><Input required minLength={2} value={classPromotionForm.period} onChange={(event) => setClassPromotionForm({ ...classPromotionForm, period: event.target.value })} /></Field>
            <Field label="السبب (اختياري)"><Textarea rows={2} value={classPromotionForm.reason} onChange={(event) => setClassPromotionForm({ ...classPromotionForm, reason: event.target.value })} /></Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setPromotingClass(null)}>إلغاء</Button>
              <BusyButton type="submit" busy={busy}>ترقية الصف</BusyButton>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(pendingClassDeletion)}
        onOpenChange={(open) => {
          if (!open) setPendingClassDeletion(null);
        }}
        title="حذف الصف"
        description={
          pendingClassDeletion
            ? `سيُحذف الصف «${pendingClassDeletion.name}». لا يمكن حذف صف مرتبط بطلاّب أو إسنادات؛ انقلهم أولاً.`
            : undefined
        }
        confirmLabel="حذف الصف"
        busy={busy}
        onConfirm={() => void removeClass()}
      />
    </div>
  );
}
