import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, Upload } from 'lucide-react';
import { api } from '../api/client';
import { useSchoolOptions } from '../api/hooks';
import type { ClassGroup, Member, MembershipRole, Paginated } from '../api/types';
import { MEMBER_STATUS_LABELS } from '../i18n/status';
import { ROLE_LABELS } from '../components/Layout';
import { AssignmentsPanel } from '../components/AssignmentsPanel';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, NativeSelect, Pagination, SearchableSelect, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea } from '../components/ui';

type ImportResult = { created: number; failed: number; errors: Array<{ line: number; reason: string }>; codes: Array<{ email: string; code: string }> };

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
  const [classPage, setClassPage] = useState(1);
  const [memberPage, setMemberPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [classResult, setClassResult] = useState<Paginated<ClassGroup>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [memberResult, setMemberResult] = useState<Paginated<Member>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [modal, setModal] = useState<'class' | 'member' | 'import' | null>(null);
  const [classForm, setClassForm] = useState({ name: '', grade: '' });
  const [memberForm, setMemberForm] = useState({ email: '', name: '', role: 'STUDENT' as MembershipRole, password: '', classGroupId: '' });
  const [csv, setCsv] = useState('');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const roleOptions = memberRole ? [memberRole] : ROLES;

  const load = useCallback(() => {
    if (!schoolId) {
      setClassResult({ items: [], total: 0, page: classPage, pageSize, totalPages: 1 });
      setMemberResult({ items: [], total: 0, page: memberPage, pageSize, totalPages: 1 });
      return;
    }
    const query = new URLSearchParams({ pageSize: String(pageSize) });
    const memberQuery = new URLSearchParams(query);
    if (memberRole) memberQuery.set('role', memberRole);
    Promise.all([
      api<Paginated<ClassGroup>>(`/schools/${schoolId}/classes?${query}&page=${classPage}`),
      api<Paginated<Member>>(`/schools/${schoolId}/members?${memberQuery}&page=${memberPage}`),
    ])
      .then(([classData, memberData]) => {
        setClassResult(classData);
        setMemberResult(memberData);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [schoolId, classPage, memberPage, pageSize, memberRole]);

  useEffect(load, [load]);

  useEffect(() => {
    if (!initialModal) return;
    setModal(initialModal);
    onActionConsumed?.();
  }, [initialModal, onActionConsumed]);

  useEffect(() => {
    setClassPage(1);
    setMemberPage(1);
  }, [schoolId]);

  useEffect(() => {
    if (!schoolId && schools.length === 1) onSchoolChange(schools[0].id);
  }, [schools, schoolId, onSchoolChange]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (modal === 'class') {
        await api(`/schools/${schoolId}/classes`, {
          method: 'POST',
          body: { name: classForm.name, ...(classForm.grade ? { grade: classForm.grade } : {}) },
        });
        setClassForm({ name: '', grade: '' });
        setNotice('تم إنشاء الصف');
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
      } else if (modal === 'import') {
        const result = await api<ImportResult>(`/schools/${schoolId}/members/import`, {
          method: 'POST',
          body: { csv },
        });
        setImportResult(result);
        setNotice(`تم استيراد ${result.created} طالب`);
      }
      setModal(null);
      setClassPage(1);
      setMemberPage(1);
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

      <div className={embedded ? 'flex flex-wrap items-center gap-2' : 'filter-bar'}>
        {!embedded && (
          <Field label="المدرسة">
            <SearchableSelect
              clearable
              label="المدرسة"
              placeholder="اختر مدرسة"
              searchPlaceholder="ابحث عن مدرسة"
              emptyMessage="لا توجد مدارس"
              value={schoolId}
              onValueChange={(nextSchoolId) => {
                onSchoolChange(nextSchoolId);
                setMemberForm((current) => ({ ...current, classGroupId: '' }));
              }}
              options={schools.map((school) => ({
                value: school.id,
                label: school.name,
              }))}
            />
          </Field>
        )}
        {schoolId && (
          <div className="row">
            <Button type="button" onClick={() => setModal('class')}>
              <Plus className="size-4" aria-hidden />
              صف جديد
            </Button>
            <Button type="button" onClick={() => setModal('member')}>
              <Plus className="size-4" aria-hidden />
              عضو جديد
            </Button>
            <Button type="button" variant="outline" onClick={() => setModal('import')}>
              <Upload className="size-4" aria-hidden />
              استيراد CSV
            </Button>
          </div>
        )}
      </div>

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
        <div className="two-column">
          <Card title="الصفوف" subtitle={`${classResult.total} صف`}>
            {classResult.items.length === 0 ? (
              <Empty>لا توجد صفوف.</Empty>
            ) : (
              <div className="list">
                {classResult.items.map((item) => (
                  <div key={item.id} className="list-item">
                    <strong>{item.name}</strong>
                    {item.grade && <Badge>{item.grade}</Badge>}
                  </div>
                ))}
              </div>
            )}
            <Pagination
              {...classResult}
              onPageChange={setClassPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setClassPage(1);
              }}
            />
          </Card>

          <Card
            title={memberRole === 'STUDENT' ? 'الطلاب' : 'الأعضاء'}
            subtitle={`${memberResult.total} ${memberRole === 'STUDENT' ? 'طالب' : 'عضو'}`}
          >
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
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                onClick={() => void regenerateCode(member)}
                              >
                                توليد
                              </Button>
                            </div>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </TableCell>
                        <TableCell>{ROLE_LABELS[member.role] ?? member.role}</TableCell>
                        <TableCell>{member.classGroup?.name ?? '—'}</TableCell>
                        <TableCell><Badge tone={member.status === 'ACTIVE' ? 'success' : 'neutral'}>{MEMBER_STATUS_LABELS[member.status]}</Badge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <Pagination
              {...memberResult}
              onPageChange={setMemberPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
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
        <Modal title="صف جديد" onClose={() => setModal(null)}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="اسم الصف"><Input required minLength={2} value={classForm.name} onChange={(e) => setClassForm({ ...classForm, name: e.target.value })} /></Field>
            <Field label="المرحلة (اختياري)"><Input value={classForm.grade} onChange={(e) => setClassForm({ ...classForm, grade: e.target.value })} /></Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setModal(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'member' && (
        <Modal title="عضو جديد" onClose={() => setModal(null)}>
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
              <Button type="button" variant="ghost" onClick={() => setModal(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy}>حفظ</Button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'import' && (
        <Modal title="استيراد طلاب من CSV" onClose={() => setModal(null)} wide>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="ملف CSV" hint="كل سطر: الاسم,الإيميل,اسم الصف (اختياري). تظهر رموز الدخول في جدول الأعضاء بعد الاستيراد.">
              <Input type="file" accept=".csv,text/csv" onChange={(e) => void readFile(e.target.files?.[0])} />
            </Field>
            <Field label="أو الصق محتوى الملف">
              <Textarea dir="ltr" rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="احمد,ahmad@example.com,أول متوسط" />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setModal(null)}>إلغاء</Button>
              <Button type="submit"  disabled={busy || !csv.trim()}>استيراد</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
