import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../api/client';
import type { LiveDeliveryMode, School } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { Badge, Card, Empty, ErrorBanner, errorText, Field, Modal, SuccessBanner } from '../components/ui';
import type { TabKey } from '../components/Layout';

const MODE_LABELS: Record<LiveDeliveryMode, string> = {
  PLATFORM_ONLY: 'مدرسو المنصة فقط',
  SCHOOL_ONLY: 'معلمو المدرسة فقط',
  BOTH: 'كلاهما',
};

type Form = {
  name: string;
  code: string;
  vatNumber: string;
  address: string;
  liveDeliveryMode: LiveDeliveryMode;
};

const EMPTY_FORM: Form = {
  name: '',
  code: '',
  vatNumber: '',
  address: '',
  liveDeliveryMode: 'BOTH',
};

export function SchoolsPage({ onManage }: { onManage: (schoolId: string, tab: TabKey) => void }) {
  const { me } = useAuth();
  const [schools, setSchools] = useState<School[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<School[]>('/schools')
      .then((rows) => {
        setSchools(rows);
        setError(null);
      })
      .catch((err: unknown) => {
        setSchools([]);
        setError(errorText(err));
      });
  }, []);

  useEffect(load, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api<School>('/schools', {
        method: 'POST',
        body: {
          name: form.name,
          code: form.code,
          ...(form.vatNumber ? { vatNumber: form.vatNumber } : {}),
          ...(form.address ? { address: form.address } : {}),
          liveDeliveryMode: form.liveDeliveryMode,
        },
      });
      setForm(EMPTY_FORM);
      setShowForm(false);
      setNotice('تم إنشاء المدرسة بنجاح');
      load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const isOwner = me?.globalRole === 'PLATFORM_OWNER';

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>المدارس</h1>
          <p className="muted">كل مدرسة مستأجر مستقل بصلاحيات ومستخدمين منفصلين.</p>
        </div>
        {isOwner && (
          <button type="button" className="button primary" onClick={() => setShowForm(true)}>
            مدرسة جديدة
          </button>
        )}
      </div>

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      <Card title="قائمة المدارس" subtitle={`${schools.length} مدرسة`}>
        {schools.length === 0 ? (
          <Empty>لا توجد مدارس لعرضها.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>المدرسة</th>
                  <th>الكود</th>
                  <th>نمط اللايف</th>
                  <th>الأعضاء</th>
                  <th>التراخيص</th>
                  <th>الفواتير</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {schools.map((school) => (
                  <tr key={school.id}>
                    <td>
                      <strong>{school.name}</strong>
                      {school.address && <small className="muted block">{school.address}</small>}
                    </td>
                    <td dir="ltr">{school.code}</td>
                    <td>
                      <Badge tone="info">{MODE_LABELS[school.liveDeliveryMode]}</Badge>
                    </td>
                    <td>{school._count?.memberships ?? '—'}</td>
                    <td>{school._count?.licenses ?? '—'}</td>
                    <td>{school._count?.invoices ?? '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="button small"
                        onClick={() => onManage(school.id, 'members')}
                      >
                        إدارة الأعضاء
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {showForm && (
        <Modal title="إنشاء مدرسة" onClose={() => setShowForm(false)}>
          <form className="form-grid" onSubmit={(event) => void create(event)}>
            <Field label="اسم المدرسة">
              <input required minLength={2} value={form.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label="كود المدرسة" hint="حروف أو أرقام أو _ أو - فقط">
              <input
                required
                dir="ltr"
                pattern="[A-Za-z0-9_-]+"
                value={form.code}
                onChange={(e) => set('code', e.target.value)}
              />
            </Field>
            <Field label="الرقم الضريبي (اختياري)">
              <input dir="ltr" value={form.vatNumber} onChange={(e) => set('vatNumber', e.target.value)} />
            </Field>
            <Field label="العنوان (اختياري)">
              <input value={form.address} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="نمط تسليم اللايف" hint="يُحدَّد عند الإنشاء ولا يتغير لاحقاً">
              <select
                value={form.liveDeliveryMode}
                onChange={(e) => set('liveDeliveryMode', e.target.value as LiveDeliveryMode)}
              >
                {(Object.keys(MODE_LABELS) as LiveDeliveryMode[]).map((mode) => (
                  <option key={mode} value={mode}>
                    {MODE_LABELS[mode]}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-actions">
              <button type="button" className="button ghost" onClick={() => setShowForm(false)}>
                إلغاء
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? 'جارٍ الإنشاء...' : 'إنشاء'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
