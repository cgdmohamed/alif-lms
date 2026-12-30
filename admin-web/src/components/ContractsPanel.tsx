import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { api, formatDate } from '../api/client';
import type { Invoice, Paginated } from '../api/types';
import { StatusBadge } from './StatusBadge';
import { Button, Card, Empty, ErrorBanner, errorText, Field, Input, Modal, ModalCancel, NativeSelect, Pagination, SuccessBanner, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui';

type ContractStatus = 'DRAFT' | 'APPROVED' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED';

type Contract = {
  id: string;
  schoolId: string;
  schoolName: string;
  number: string;
  offerId: string;
  status: ContractStatus;
  startDate: string;
  endDate: string;
  signedAt: string | null;
  renewals: Array<{ id: string; number: string }>;
};

type SeatRow = {
  licenseId: string;
  schoolName: string;
  courseId: string;
  courseTitle: string;
  contractId: string | null;
  contractNumber: string | null;
  seats: number;
  used: number;
  remaining: number;
  expiresAt: string;
};

type SeatItem = { courseId: string; courseTitle: string; seats: number; used: number };

type Action =
  | { kind: 'create' }
  | { kind: 'approve' | 'activate' | 'terminate'; contract: Contract }
  | { kind: 'renew'; contract: Contract; seatItems?: SeatItem[] };

const TITLES: Record<Action['kind'], string> = {
  create: 'عقد جديد',
  approve: 'اعتماد العقد',
  activate: 'تفعيل العقد',
  terminate: 'إنهاء العقد',
  renew: 'تجديد العقد',
};

/** Pickers need the whole list, not only its newest page. */
async function fetchAll<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const result = await api<Paginated<T>>(`${path}&page=${page}&pageSize=100`);
    items.push(...result.items);
    if (page >= result.totalPages) return items;
  }
}

const emptyPage = <T,>(): Paginated<T> => ({ items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 });
// Contract periods are Saudi calendar days, whatever time zone the viewer is in.
const contractDay = (value: string) => new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'Asia/Riyadh' });
const startOfDay = (value: string) => `${value}T00:00:00+03:00`;
const endOfDay = (value: string) => `${value}T23:59:59+03:00`;

/** Contracts and seat usage. Everyone with billing access reads; the platform owner acts. */
export function ContractsPanel({ schoolId, isOwner, onChanged }: {
  schoolId: string;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const [contractPage, setContractPage] = useState(1);
  const [seatPage, setSeatPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [contracts, setContracts] = useState<Paginated<Contract>>(emptyPage);
  const [seats, setSeats] = useState<Paginated<SeatRow>>(emptyPage);
  const [invoices, setInvoices] = useState<Array<Invoice & { offerId: string }>>([]);
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    const query = (page: number) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (schoolId) params.set('schoolId', schoolId);
      return params.toString();
    };
    Promise.all([
      api<Paginated<Contract>>(`/billing/contracts?${query(contractPage)}`),
      api<Paginated<SeatRow>>(`/billing/seats?${query(seatPage)}`),
    ])
      .then(([nextContracts, nextSeats]) => {
        setContracts(nextContracts);
        setSeats(nextSeats);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [schoolId, contractPage, seatPage, pageSize]);

  useEffect(() => load(), [load]);
  useEffect(() => { setContractPage(1); setSeatPage(1); setNotice(null); setError(null); }, [schoolId]);

  const open = async (next: Action) => {
    setError(null);
    setNotice(null);
    if (next.kind === 'create') {
      try {
        const [list, existing] = await Promise.all([
          fetchAll<Invoice & { offerId: string }>(`/billing/invoices?schoolId=${schoolId}`),
          fetchAll<Contract>(`/billing/contracts?schoolId=${schoolId}`),
        ]);
        const used = new Set(existing.map((item) => item.offerId));
        setInvoices(list.filter((item) => item.status !== 'VOID' && item.status !== 'DRAFT' && !used.has(item.offerId)));
      } catch (err) {
        setError(errorText(err));
        return;
      }
    }
    if (next.kind === 'renew') {
      try {
        const { seatItems } = await api<{ seatItems: SeatItem[] }>(
          `/billing/contracts/${next.contract.id}?schoolId=${next.contract.schoolId}`,
        );
        setAction({ ...next, seatItems });
      } catch (err) {
        setError(errorText(err));
      }
      return;
    }
    setAction(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!action) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? '').trim();
    setBusy(true);
    setError(null);
    try {
      if (action.kind === 'create') {
        await api('/billing/contracts', {
          method: 'POST',
          body: {
            schoolId,
            offerId: text('offerId'),
            deliveryMode: text('deliveryMode'),
            serviceScope: text('serviceScope') || undefined,
            startDate: startOfDay(text('startDate')),
            endDate: endOfDay(text('endDate')),
          },
        });
      } else if (action.kind === 'renew') {
        const items = (action.seatItems ?? []).map((item) => ({
          courseId: item.courseId,
          seats: Number(form.get(`seats-${item.courseId}`)),
        }));
        await api(`/billing/contracts/${action.contract.id}/renew`, {
          method: 'POST',
          body: {
            startDate: startOfDay(text('startDate')),
            endDate: endOfDay(text('endDate')),
            items,
          },
        });
      } else {
        await api(`/billing/contracts/${action.contract.id}/status`, {
          method: 'PATCH',
          body: {
            status: action.kind === 'approve' ? 'APPROVED' : action.kind === 'activate' ? 'ACTIVE' : 'TERMINATED',
            ...(action.kind === 'approve' ? { signedAt: startOfDay(text('signedAt')) } : {}),
            ...(action.kind === 'terminate' ? { reason: text('reason') } : {}),
          },
        });
      }
      setNotice(action.kind === 'renew' ? 'تم إنشاء عقد التجديد وإصدار فاتورته.' : 'تم حفظ العقد.');
      setAction(null);
      load();
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const nextDay = (iso: string) => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10);
  const resize = (size: number) => { setPageSize(size); setContractPage(1); setSeatPage(1); };

  return (
    <>
      <Card
        title="العقود"
        subtitle={isOwner && !schoolId ? 'اختر مدرسة من الأعلى لإنشاء عقد.' : `${contracts.total} عقد`}
        actions={isOwner && schoolId ? (
          <Button type="button" size="sm" onClick={() => void open({ kind: 'create' })}>
            <Plus className="size-4" aria-hidden /> عقد جديد
          </Button>
        ) : undefined}
      >
        {!action && <ErrorBanner error={error} />}
        <SuccessBanner message={notice} />
        {contracts.items.length === 0 ? (
          <Empty>لا توجد عقود.</Empty>
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الرقم</TableHead>
                  <TableHead>المدرسة</TableHead>
                  <TableHead>المدة</TableHead>
                  <TableHead>الحالة</TableHead>
                  {isOwner && <TableHead>إجراء</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {contracts.items.map((contract) => (
                  <TableRow key={contract.id}>
                    <TableCell dir="ltr">{contract.number}</TableCell>
                    <TableCell>{contract.schoolName}</TableCell>
                    <TableCell>{contractDay(contract.startDate)} – {contractDay(contract.endDate)}</TableCell>
                    <TableCell><StatusBadge status={contract.status} domain="contract" /></TableCell>
                    {isOwner && (
                      <TableCell>
                        <div className="row wrap">
                          {contract.status === 'DRAFT' && <Button type="button" size="sm" variant="outline" onClick={() => void open({ kind: 'approve', contract })}>اعتماد</Button>}
                          {contract.status === 'APPROVED' && <Button type="button" size="sm" variant="outline" onClick={() => void open({ kind: 'activate', contract })}>تفعيل</Button>}
                          {(contract.status === 'ACTIVE' || contract.status === 'EXPIRED') && contract.renewals.length === 0 && (
                            <Button type="button" size="sm" variant="outline" onClick={() => void open({ kind: 'renew', contract })}>تجديد</Button>
                          )}
                          {contract.status === 'ACTIVE' && <Button type="button" size="sm" variant="destructive" onClick={() => void open({ kind: 'terminate', contract })}>إنهاء</Button>}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <Pagination {...contracts} onPageChange={setContractPage} onPageSizeChange={resize} />
      </Card>

      <Card title="استخدام المقاعد" subtitle={`${seats.total} ترخيص ساري`}>
        {seats.items.length === 0 ? (
          <Empty>لا توجد مقاعد مفعّلة.</Empty>
        ) : (
          <div className="table-wrap">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الدورة</TableHead>
                  <TableHead>المدرسة</TableHead>
                  <TableHead>العقد</TableHead>
                  <TableHead>المستخدم</TableHead>
                  <TableHead>المتبقي</TableHead>
                  <TableHead>ينتهي</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {seats.items.map((row) => (
                  <TableRow key={row.licenseId}>
                    <TableCell>{row.courseTitle}</TableCell>
                    <TableCell>{row.schoolName}</TableCell>
                    <TableCell dir="ltr">{row.contractNumber ?? '—'}</TableCell>
                    <TableCell><bdi dir="ltr">{row.used}/{row.seats}</bdi></TableCell>
                    <TableCell>{row.remaining}</TableCell>
                    <TableCell>{formatDate(row.expiresAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <Pagination {...seats} onPageChange={setSeatPage} onPageSizeChange={resize} />
      </Card>

      {action && (
        <Modal title={TITLES[action.kind]} onClose={() => setAction(null)} busy={busy}>
          <form className="form-grid" onSubmit={(event) => void submit(event)}>
            <ErrorBanner error={error} />
            {action.kind === 'create' && (
              <>
                <Field label="الفاتورة" hint={invoices.length ? undefined : 'أصدر عرضاً وفاتورة لهذه المدرسة أولاً.'}>
                  <NativeSelect name="offerId" required>
                    {invoices.map((invoice) => <option key={invoice.id} value={invoice.offerId}>{invoice.number}</option>)}
                  </NativeSelect>
                </Field>
                <Field label="طريقة التقديم">
                  <NativeSelect name="deliveryMode" defaultValue="ONLINE">
                    <option value="ONLINE">عن بعد</option>
                    <option value="ONSITE">حضوري</option>
                    <option value="HYBRID">مدمج</option>
                  </NativeSelect>
                </Field>
                <Field label="نطاق الخدمة (اختياري)">
                  <Input name="serviceScope" maxLength={2000} />
                </Field>
              </>
            )}
            {(action.kind === 'create' || action.kind === 'renew') && (
              <>
                <Field label="تاريخ البداية">
                  <Input name="startDate" type="date" required defaultValue={action.kind === 'renew' ? nextDay(action.contract.endDate) : undefined} />
                </Field>
                <Field label="تاريخ النهاية">
                  <Input name="endDate" type="date" required />
                </Field>
              </>
            )}
            {action.kind === 'renew' && action.seatItems?.map((item) => (
              <Field key={item.courseId} label={`مقاعد ${item.courseTitle}`} hint={`المستخدم حالياً: ${item.used}`}>
                <Input name={`seats-${item.courseId}`} type="number" required min={Math.max(1, item.used)} defaultValue={item.seats} />
              </Field>
            ))}
            {action.kind === 'approve' && (
              <Field label="تاريخ التوقيع">
                <Input name="signedAt" type="date" required defaultValue={action.contract.signedAt?.slice(0, 10)} />
              </Field>
            )}
            {action.kind === 'activate' && <p className="muted text-sm">يتطلب التفعيل فاتورة مدفوعة وتراخيص مفعّلة.</p>}
            {action.kind === 'terminate' && (
              <>
                <p className="text-sm text-destructive">ستنتهي تراخيص هذا العقد فوراً ويفقد الطلاب الوصول إلى دوراته. لا يمكن التراجع.</p>
                <Field label="سبب الإنهاء">
                  <Input name="reason" required maxLength={500} />
                </Field>
              </>
            )}
            <div className="form-actions">
              <ModalCancel disabled={busy}>إلغاء</ModalCancel>
              <Button type="submit" variant={action.kind === 'terminate' ? 'destructive' : 'default'} disabled={busy || (action.kind === 'create' && invoices.length === 0)}>
                {busy ? 'جارٍ الحفظ...' : 'تأكيد'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
