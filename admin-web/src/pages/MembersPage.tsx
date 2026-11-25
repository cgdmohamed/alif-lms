import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2, Upload, Users } from 'lucide-react';
import { api } from '../api/client';
import { useSchoolOptions } from '../api/hooks';
import { useAuth } from '../auth/AuthProvider';
import type { ClassGroup, Member, MembershipRole, Paginated } from '../api/types';
import { ROLE_LABELS } from '../components/Layout';
import { AssignmentsPanel } from '../components/AssignmentsPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, NativeSelect, Pagination, SearchableSelect, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from '../components/ui';

type ImportResult = { created: number; failed: number; errors: Array<{ line: number; reason: string }>; codes: Array<{ email: string; code: string }> };
type ClassFilter = { id: string; name: string };

const ROLES: MembershipRole[] = ['SCHOOL_ADMIN', 'SCHOOL_TEACHER', 'STUDENT'];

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
  const [modal, setModal] = useState<'class' | 'member' | 'import' | null>(null);
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [pendingClassDeletion, setPendingClassDeletion] = useState<ClassGroup | null>(null);
  const [classForm, setClassForm] = useState({ name: '', grade: '' });
  const [memberForm, setMemberForm] = useState({ email: '', name: '', role: 'STUDENT' as MembershipRole, password: '', classGroupId: '' });
  const [csv, setCsv] = useState('');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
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
  }, [schoolId]);

  useEffect(() => {
    if (!schoolId && schools.length === 1) onSchoolChange(schools[0].id);
  }, [schools, schoolId, onSchoolChange]);

  const closeModal = () => {
    setModal(null);
    setEditingClassId(null);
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
        <div className="page-title">
          <div>
            <h1>الأعضاء والصفوف</h1>
            <p className="muted">أضف الطلاب والمعلمين يدوياً أو استوردهم من ملف CSV.</p>
          </div>
        </div>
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
        <Empty>اختر مدرسة لعرض صفوفها وأعضائها.</Empty>
      ) : (
        <div className="space-y-4">
          <Card
            title="الصفوف"
            subtitle={`${classResult.total} صف${classSearch ? ' · نتائج البحث' : ''}`}
            actions={canManage ? (
              <Button type="button" onClick={() => openClassForm()}>
                <Plus className="size-4" aria-hidden />
                صف جديد
              </Button>
            ) : null}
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
              <Empty>{classSearch ? 'لا توجد صفوف تطابق البحث.' : 'لا توجد صفوف.'}</Empty>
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
                                  onClick={() => openClassForm(item)}
                                  aria-label={`تعديل ${item.name}`}
                                >
                                  <Pencil className="size-4" aria-hidden />
                                  تعديل
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="text-destructive"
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
          </Card>

          <Card
            title={effectiveMemberRole === 'STUDENT' ? 'الطلاب' : 'الأعضاء'}
            subtitle={`${memberResult.total} ${effectiveMemberRole === 'STUDENT' ? 'طالب' : 'عضو'}`}
            actions={canManage ? (
              <div className="row">
                <Button type="button" onClick={() => setModal('member')}>
                  <Plus className="size-4" aria-hidden />
                  عضو جديد
                </Button>
                <Button type="button" variant="outline" onClick={() => setModal('import')}>
                  <Upload className="size-4" aria-hidden />
                  استيراد CSV
                </Button>
              </div>
            ) : null}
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
            {memberResult.items.length === 0 ? (
              <Empty>لا توجد أعضاء.</Empty>
            ) : (
              <div className="table-wrap">
                <Table>
                  <TableHeader><TableRow><TableHead>الاسم</TableHead><TableHead>الإيميل</TableHead><TableHead>رمز الدخول</TableHead><TableHead>الدور</TableHead><TableHead>الصف</TableHead><TableHead>الحالة</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {memberResult.items.map((member) => (
                      <TableRow key={member.id}>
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
          </Card>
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
              <Button type="submit" disabled={busy}>{editingClassId ? 'حفظ التعديلات' : 'حفظ'}</Button>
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
                <Input value="سيُولَّد بعد الحفظ" disabled readOnly />
              </Field>
            )}
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={closeModal}>إلغاء</Button>
              <Button type="submit" disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'import' && (
        <Modal title="استيراد طلاب من CSV" onClose={closeModal} wide>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="ملف CSV" hint="كل سطر: الاسم,الإيميل,اسم الصف (اختياري). تظهر رموز الدخول في جدول الأعضاء بعد الاستيراد.">
              <Input type="file" accept=".csv,text/csv" onChange={(e) => void readFile(e.target.files?.[0])} />
            </Field>
            <Field label="أو الصق محتوى الملف">
              <Textarea dir="ltr" rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="احمد,ahmad@example.com,أول متوسط" />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={closeModal}>إلغاء</Button>
              <Button type="submit" disabled={busy || !csv.trim()}>استيراد</Button>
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
