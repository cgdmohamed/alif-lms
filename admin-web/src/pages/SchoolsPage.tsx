import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, Plus } from 'lucide-react';
import { api, apiDownload } from '../api/client';
import type { LiveDeliveryMode, Paginated, School } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import type { PageActionProps } from '../components/Layout';
import { Badge, Button, ErrorBanner, errorText, Field, Input, Modal, Pagination, SegmentedToggle, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui';
import { PageHeader, PageSection, BusyButton, EmptyState, LoadingState, ErrorState } from '@/components/system';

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
  const [loading, setLoading] = useState(true);
  const request = useRef(0);

  const load = useCallback((targetPage = page) => {
    const current = ++request.current;
    setLoading(true);
    const params = new URLSearchParams({ page: String(targetPage), pageSize: String(pageSize) });
    api<Paginated<School>>(`/schools?${params.toString()}`)
      .then((data) => {
        if (current !== request.current) return;
        setResult(data);
        setError(null);
      })
      .catch((err: unknown) => {
        if (current !== request.current) return;
        setResult({ items: [], total: 0, page: targetPage, pageSize, totalPages: 1 });
        setError(errorText(err));
      })
      .finally(() => { if (current === request.current) setLoading(false); });
  }, [page, pageSize]);

  useEffect(() => { load(); return () => { ++request.current; }; }, [load]);

  useEffect(() => {
    if (initialAction === 'create-school') {
      setShowForm(true);
      onActionConsumed?.();
    }
  }, [initialAction, onActionConsumed]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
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
      <PageHeader
        title="المدارس"
        description="كل مدرسة مستأجر مستقل بصلاحيات ومستخدمين منفصلين."
        actions={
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
        }
      />

      <SuccessBanner message={notice} />
      {showForm && <ErrorBanner error={error} />}

      <PageSection title="قائمة المدارس" description={loading || error ? undefined : `${result.total} مدرسة`}>
        {loading ? <LoadingState label="جارٍ تحميل المدارس..." /> : error ? <ErrorState message={error} onRetry={() => load()} /> : result.items.length === 0 ? (
          <EmptyState title="لا توجد مدارس لعرضها." action={isOwner ? <Button onClick={() => setShowForm(true)}>مدرسة جديدة</Button> : undefined} />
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
        {!loading && !error && <Pagination
          {...result}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />}
      </PageSection>

      {showForm && (
        <Modal title="إنشاء مدرسة" onClose={() => setShowForm(false)}>
          <ErrorBanner error={error} />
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
            <Field label="نمط تسليم اللقاءات" hint="يمكن تعديله لاحقاً من صفحة المدرسة" className="md:col-span-2">
              <SegmentedToggle
                value={form.liveDeliveryMode}
                onChange={(value) => set('liveDeliveryMode', value as LiveDeliveryMode)}
                options={(Object.keys(MODE_LABELS) as LiveDeliveryMode[]).map((mode) => ({
                  value: mode,
                  label: MODE_LABELS[mode],
                }))}
              />
            </Field>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setShowForm(false)}>
                إلغاء
              </Button>
              <BusyButton type="submit" busy={busy} busyLabel="جارٍ الإنشاء...">
                إنشاء
              </BusyButton>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
