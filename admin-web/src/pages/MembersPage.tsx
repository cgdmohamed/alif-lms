import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { useSchoolOptions } from '../api/hooks';
import type { ClassGroup, Member, MembershipRole } from '../api/types';
import { ROLE_LABELS } from '../components/Layout';
import { Badge, Card, Empty, ErrorBanner, errorText, Field, Modal, SuccessBanner } from '../components/ui';

type ImportResult = { created: number; failed: number; errors: Array<{ line: number; reason: string }>; passwords: Array<{ email: string; password: string }> };

const ROLES: MembershipRole[] = ['SCHOOL_ADMIN', 'SCHOOL_TEACHER', 'STUDENT'];

export function MembersPage({
  schoolId,
  onSchoolChange,
}: {
  schoolId: string;
  onSchoolChange: (id: string) => void;
}) {
  const { schools } = useSchoolOptions();
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [modal, setModal] = useState<'class' | 'member' | 'import' | null>(null);
  const [classForm, setClassForm] = useState({ name: '', grade: '' });
  const [memberForm, setMemberForm] = useState({ email: '', name: '', role: 'STUDENT' as MembershipRole, password: '', classGroupId: '' });
  const [csv, setCsv] = useState('');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!schoolId) {
      setClasses([]);
      setMembers([]);
      return;
    }
    Promise.all([
      api<ClassGroup[]>(`/schools/${schoolId}/classes`),
      api<Member[]>(`/schools/${schoolId}/members`),
    ])
      .then(([classRows, memberRows]) => {
        setClasses(classRows);
        setMembers(memberRows);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [schoolId]);

  useEffect(load, [load]);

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
            ...(memberForm.password ? { password: memberForm.password } : {}),
            ...(memberForm.classGroupId ? { classGroupId: memberForm.classGroupId } : {}),
          },
        });
        setNotice(
          created.generatedPassword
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
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File | undefined) => {
    if (file) setCsv(await file.text());
  };

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>الأعضاء والصفوف</h1>
          <p className="muted">أضف الطلاب والمعلمين يدوياً أو استوردهم من ملف CSV.</p>
        </div>
      </div>

      <div className="filter-bar">
        <Field label="المدرسة">
          <select value={schoolId} onChange={(e) => onSchoolChange(e.target.value)}>
            <option value="">اختر مدرسة</option>
            {schools.map((school) => <option key={school.id} value={school.id}>{school.name}</option>)}
          </select>
        </Field>
        {schoolId && (
          <div className="row">
            <button type="button" className="button" onClick={() => setModal('class')}>صف جديد</button>
            <button type="button" className="button primary" onClick={() => setModal('member')}>عضو جديد</button>
            <button type="button" className="button" onClick={() => setModal('import')}>استيراد CSV</button>
          </div>
        )}
      </div>

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />
      {importResult && importResult.failed > 0 && (
        <div className="banner error">
          فشل {importResult.failed} سطر:
          {importResult.errors.map((item) => ` سطر ${item.line} (${item.reason});`).join('')}
        </div>
      )}

      {!schoolId ? (
        <Empty>اختر مدرسة لعرض صفوفها وأعضائها.</Empty>
      ) : (
        <div className="two-column">
          <Card title="الصفوف" subtitle={`${classes.length} صف`}>
            {classes.length === 0 ? (
              <Empty>لا توجد صفوف.</Empty>
            ) : (
              <div className="list">
                {classes.map((item) => (
                  <div key={item.id} className="list-item">
                    <strong>{item.name}</strong>
                    {item.grade && <Badge>{item.grade}</Badge>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="الأعضاء" subtitle={`${members.length} عضو`}>
            {members.length === 0 ? (
              <Empty>لا توجد أعضاء.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>الاسم</th><th>الإيميل</th><th>الدور</th><th>الصف</th><th>الحالة</th></tr></thead>
                  <tbody>
                    {members.map((member) => (
                      <tr key={member.id}>
                        <td>{member.user.name}</td>
                        <td dir="ltr">{member.user.email}</td>
                        <td>{ROLE_LABELS[member.role] ?? member.role}</td>
                        <td>{member.classGroup?.name ?? '—'}</td>
                        <td><Badge tone={member.status === 'ACTIVE' ? 'success' : 'neutral'}>{member.status}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {modal === 'class' && (
        <Modal title="صف جديد" onClose={() => setModal(null)}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="اسم الصف"><input required minLength={2} value={classForm.name} onChange={(e) => setClassForm({ ...classForm, name: e.target.value })} /></Field>
            <Field label="المرحلة (اختياري)"><input value={classForm.grade} onChange={(e) => setClassForm({ ...classForm, grade: e.target.value })} /></Field>
            <div className="form-actions">
              <button type="button" className="button ghost" onClick={() => setModal(null)}>إلغاء</button>
              <button type="submit" className="button primary" disabled={busy}>حفظ</button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'member' && (
        <Modal title="عضو جديد" onClose={() => setModal(null)}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="الاسم"><input required minLength={2} value={memberForm.name} onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })} /></Field>
            <Field label="الإيميل"><input required type="email" dir="ltr" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} /></Field>
            <Field label="الدور">
              <select value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value as MembershipRole })}>
                {ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
              </select>
            </Field>
            <Field label="الصف">
              <select value={memberForm.classGroupId} onChange={(e) => setMemberForm({ ...memberForm, classGroupId: e.target.value })}>
                <option value="">بدون صف</option>
                {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="كلمة المرور (اختياري)" hint="تُولَّد تلقائياً وتظهر بعد الإنشاء إن تُركت فارغة">
              <input type="password" value={memberForm.password} onChange={(e) => setMemberForm({ ...memberForm, password: e.target.value })} />
            </Field>
            <div className="form-actions">
              <button type="button" className="button ghost" onClick={() => setModal(null)}>إلغاء</button>
              <button type="submit" className="button primary" disabled={busy}>حفظ</button>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'import' && (
        <Modal title="استيراد طلاب من CSV" onClose={() => setModal(null)} wide>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <Field label="ملف CSV" hint="كل سطر: الاسم,الإيميل,اسم الصف (اختياري)">
              <input type="file" accept=".csv,text/csv" onChange={(e) => void readFile(e.target.files?.[0])} />
            </Field>
            <Field label="أو الصق محتوى الملف">
              <textarea dir="ltr" rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder="احمد,ahmad@example.com,أول متوسط" />
            </Field>
            <div className="form-actions">
              <button type="button" className="button ghost" onClick={() => setModal(null)}>إلغاء</button>
              <button type="submit" className="button primary" disabled={busy || !csv.trim()}>استيراد</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
