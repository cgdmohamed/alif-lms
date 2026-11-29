import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Plus } from 'lucide-react';
import { api, apiDownload } from '../api/client';
import type { LiveDeliveryMode, Paginated, School } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import type { PageActionProps } from '../components/Layout';
import { Badge, Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, NativeSelect, Pagination, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui';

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

export function SchoolsPage({
  onProfile,
  initialAction,
  onActionConsumed,
}: {
  onProfile: (schoolId: string, schoolName: string, initialTab?: string) => void;
} & PageActionProps) {
  const { me } = useAuth();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState<Paginated<School>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1,
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const load = useCallback((targetPage = page) => {
    const params = new URLSearchParams({ page: String(targetPage), pageSize: String(pageSize) });
    api<Paginated<School>>(`/schools?${params.toString()}`)
      .then((data) => {
        setResult(data);
        setError(null);
      })
      .catch((err: unknown) => {
        setResult({ items: [], total: 0, page: targetPage, pageSize, totalPages: 1 });
        setError(errorText(err));
      });
  }, [page, pageSize]);

  useEffect(load, [load]);

  useEffect(() => {
    if (initialAction === 'create-school') {
      setShowForm(true);
      onActionConsumed?.();
    }
  }, [initialAction, onActionConsumed]);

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
      setPage(1);
      load(1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const isOwner = me?.globalRole === 'PLATFORM_OWNER';

  const downloadCsv = async () => {
    try {
      await apiDownload('/exports/schools.csv', 'schools.csv');
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <h1>المدارس</h1>
          <p className="muted">كل مدرسة مستأجر مستقل بصلاحيات ومستخدمين منفصلين.</p>
        </div>
        <div className="row">
          <Button type="button" variant="outline" onClick={() => void downloadCsv()}>
            <Download className="size-4" aria-hidden />
            تصدير CSV
          </Button>
          {isOwner && (
            <Button type="button" onClick={() => setShowForm(true)}>
              <Plus className="size-4" aria-hidden />
              مدرسة جديدة
            </Button>
          )}
        </div>
      </div>

      <SuccessBanner message={notice} />
      <ErrorBanner error={error} />

      <Card title="قائمة المدارس" subtitle={`${result.total} مدرسة`}>
        {result.items.length === 0 ? (
          <Empty>لا توجد مدارس لعرضها.</Empty>
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>المدرسة</TableHead>
                  <TableHead>الكود</TableHead>
                  <TableHead>نمط اللقاءات</TableHead>
                  <TableHead>الأعضاء</TableHead>
                  <TableHead>التراخيص</TableHead>
                  <TableHead>الفواتير</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((school) => (
                  <TableRow key={school.id}>
                    <TableCell>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0"
                        onClick={() => onProfile(school.id, school.name)}
                      >
                        {school.name}
                      </Button>
                      {school.address && <small className="muted block">{school.address}</small>}
                    </TableCell>
                    <TableCell dir="ltr">{school.code}</TableCell>
                    <TableCell>
                      <Badge tone="info">{MODE_LABELS[school.liveDeliveryMode]}</Badge>
                    </TableCell>
                    <TableCell>{school._count?.memberships ?? '—'}</TableCell>
                    <TableCell>{school._count?.licenses ?? '—'}</TableCell>
                    <TableCell>{school._count?.invoices ?? '—'}</TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onProfile(school.id, school.name, 'members')}
                      >
                        إدارة المدرسة
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <Pagination
          {...result}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </Card>

      {showForm && (
        <Modal title="إنشاء مدرسة" onClose={() => setShowForm(false)}>
          <form className="form-grid" onSubmit={(event) => void create(event)}>
            <Field label="اسم المدرسة">
              <Input required minLength={2} value={form.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label="كود المدرسة" hint="حروف أو أرقام أو _ أو - فقط">
              <Input
                required
                dir="ltr"
                pattern="[A-Za-z0-9_-]+"
                value={form.code}
                onChange={(e) => set('code', e.target.value)}
              />
            </Field>
            <Field label="الرقم الضريبي (اختياري)">
              <Input dir="ltr" value={form.vatNumber} onChange={(e) => set('vatNumber', e.target.value)} />
            </Field>
            <Field label="العنوان (اختياري)">
              <Input value={form.address} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="نمط تسليم اللقاءات" hint="يمكن تعديله لاحقاً من صفحة المدرسة">
              <NativeSelect
                value={form.liveDeliveryMode}
                onChange={(e) => set('liveDeliveryMode', e.target.value as LiveDeliveryMode)}
              >
                {(Object.keys(MODE_LABELS) as LiveDeliveryMode[]).map((mode) => (
                  <option key={mode} value={mode}>
                    {MODE_LABELS[mode]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
                إلغاء
              </Button>
              <Button type="submit"  disabled={busy}>
                {busy ? 'جارٍ الإنشاء...' : 'إنشاء'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
