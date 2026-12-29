import { useCallback, useEffect, useState } from 'react';
import { api, apiDownload } from '../api/client';
import {
  Badge, Button, Modal, NativeSelect, Input, Field,
} from '../components/ui';

type DirectOrderDto = {
  id: string;
  number: string;
  status: 'DRAFT' | 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'REVOKED';
  kind: 'PURCHASE' | 'RENEWAL' | 'GIFT';
  quantity: number;
  unitPriceHalalas: number;
  vatBasisPoints: number;
  vatAmountHalalas: number;
  totalHalalas: number;
  periodMonths: number;
  paymentMethod: 'CASH' | 'GIFT';
  paymentNote: string | null;
  receiptRef: string | null;
  invoiceNumber: string | null;
  refundedAt: string | null;
  refundAmountHalalas: number | null;
  refundReason: string | null;
  paidAt: string | null;
  createdAt: string;
  course: { id: string; title: string };
  customer: { id: string; name: string; email: string };
  seats: Array<{
    id: string;
    learnerProfileId: string;
    learnerName: string;
    accessExpiresAt: string;
    entitlementId: string | null;
  }>;
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'مسودة',
  PENDING_PAYMENT: 'بانتظار الدفع',
  PAID: 'مدفوعة',
  CANCELLED: 'ملغاة',
  REFUNDED: 'مسترجعة',
  REVOKED: 'موقوفة',
};

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  DRAFT: 'outline',
  PENDING_PAYMENT: 'secondary',
  PAID: 'default',
  CANCELLED: 'outline',
  REFUNDED: 'destructive',
  REVOKED: 'destructive',
};

const KIND_LABEL: Record<string, string> = {
  PURCHASE: 'شراء',
  RENEWAL: 'تجديد',
  GIFT: 'هدية',
};

type ManualMode = 'DRAFT' | 'PENDING_PAYMENT' | 'PAID' | 'GIFT';

const MANUAL_MODES: Array<{ value: ManualMode; label: string; hint: string }> = [
  { value: 'DRAFT', label: 'مسودة (غير مدفوعة)', hint: 'تُحفظ للمراجعة دون إصدار فاتورة أو إتاحة الدورة.' },
  { value: 'PENDING_PAYMENT', label: 'بانتظار الدفع', hint: 'تتاح الدورة بعد تأكيد الدفع من فريق المبيعات.' },
  { value: 'PAID', label: 'مدفوعة', hint: 'يُسجّل الدفع النقدي، وتُصدر الفاتورة، وتتاح الدورة فوراً.' },
  { value: 'GIFT', label: 'هدية', hint: 'تتاح الدورة للمقاعد المحددة فوراً دون رسوم أو فاتورة.' },
];

const isUnpaid = (status: DirectOrderDto['status']) =>
  status === 'DRAFT' || status === 'PENDING_PAYMENT';

type CustomerOption = { id: string; name: string; email: string };
type LearnerOption = { id: string; name: string; grade: string | null };
type CourseOption = {
  id: string;
  title: string;
  status: string;
  directPurchaseEnabled?: boolean;
  directPriceHalalas?: number | null;
  directPeriodMonths?: number | null;
};

function formatSar(halalas: number): string {
  return `${(halalas / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ر.س`;
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString() : '—';
}

export function DirectOrdersPage() {
  const [orders, setOrders] = useState<DirectOrderDto[] | null>(null);
  const [status, setStatus] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<DirectOrderDto | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmRef, setConfirmRef] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [manualCustomerId, setManualCustomerId] = useState('');
  const [manualCourseId, setManualCourseId] = useState('');
  const [manualLearners, setManualLearners] = useState<LearnerOption[]>([]);
  const [manualSeats, setManualSeats] = useState<string[]>([]);
  const [manualMode, setManualMode] = useState<ManualMode>('PAID');
  const [manualPeriodMonths, setManualPeriodMonths] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualReceiptRef, setManualReceiptRef] = useState('');

  const load = useCallback(async (targetPage = page) => {
    try {
      const query = new URLSearchParams({ page: String(targetPage), pageSize: '20' });
      if (status) query.set('status', status);
      if (kindFilter) query.set('kind', kindFilter);
      const result = await api<{ items: DirectOrderDto[]; totalPages: number }>(
        `/storefront/admin/orders?${query.toString()}`,
      );
      setOrders(result.items);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الطلبات.');
    }
  }, [page, status, kindFilter]);

  useEffect(() => { void load(); }, [load]);

  const action = async (orderId: string, path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/storefront/admin/orders/${orderId}/${path}`, {
        method: 'POST',
        ...(body ? { body } : {}),
      });
      setSelected(null);
      setConfirmNote('');
      setConfirmRef('');
      setRefundReason('');
      setRevokeReason('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `تعذر ${path}.`);
    } finally {
      setBusy(false);
    }
  };

  const downloadInvoice = async (orderId: string, invoiceNumber: string) => {
    try {
      await apiDownload(`/storefront/admin/orders/${orderId}/invoice.pdf`, `invoice-${invoiceNumber}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنزيل الفاتورة.');
    }
  };

  const openManual = async () => {
    setError(null);
    setManualOpen(true);
    try {
      const allCustomers: CustomerOption[] = [];
      let current = 1;
      let totalPages = 1;
      do {
        const result = await api<{ items: CustomerOption[]; totalPages: number }>(
          `/storefront/admin/onboarding/customers?page=${current}&pageSize=100`,
        );
        allCustomers.push(...result.items);
        totalPages = result.totalPages;
        current += 1;
      } while (current <= totalPages);
      setCustomers(allCustomers);

      const allCourses: CourseOption[] = [];
      current = 1;
      totalPages = 1;
      do {
        const result = await api<{ items: CourseOption[]; totalPages: number }>(
          `/library/courses?page=${current}&pageSize=100`,
        );
        allCourses.push(...result.items);
        totalPages = result.totalPages;
        current += 1;
      } while (current <= totalPages);
      setCourses(allCourses.filter((course) => (
        course.status === 'PUBLISHED'
        && course.directPurchaseEnabled
        && course.directPriceHalalas != null
        && course.directPeriodMonths != null
      )));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات المبيعة اليدوية.');
    }
  };

  useEffect(() => {
    if (!manualCustomerId) {
      setManualLearners([]);
      setManualSeats([]);
      return;
    }
    let active = true;
    api<LearnerOption[]>(`/storefront/admin/onboarding/customers/${manualCustomerId}/learners`)
      .then((rows) => {
        if (active) {
          setManualLearners(rows);
          setManualSeats(rows.map((row) => row.id));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'تعذر تحميل ملفات التعلم.');
      });
    return () => { active = false; };
  }, [manualCustomerId]);

  const closeManual = () => {
    setManualOpen(false);
    setManualCustomerId('');
    setManualCourseId('');
    setManualLearners([]);
    setManualSeats([]);
    setManualMode('PAID');
    setManualPeriodMonths('');
    setManualNote('');
    setManualReceiptRef('');
  };

  const submitManual = async () => {
    if (busy || !manualCustomerId || !manualCourseId || manualSeats.length === 0) return;
    if (manualMode === 'GIFT' && manualPeriodMonths && !/^\d+$/.test(manualPeriodMonths.trim())) {
      setError('أدخل عدد الأشهر كرقم صحيح.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/storefront/admin/orders/manual', {
        method: 'POST',
        body: {
          mode: manualMode,
          customerId: manualCustomerId,
          courseId: manualCourseId,
          seats: manualSeats.map((learnerProfileId) => ({ learnerProfileId })),
          ...(manualMode === 'GIFT' && manualPeriodMonths.trim()
            ? { periodMonths: Number(manualPeriodMonths.trim()) }
            : {}),
          ...((manualMode === 'PAID' || manualMode === 'GIFT') && manualNote.trim()
            ? { paymentNote: manualNote.trim() }
            : {}),
          ...(manualMode === 'PAID' && manualReceiptRef.trim()
            ? { receiptRef: manualReceiptRef.trim() }
            : {}),
        },
      });
      closeManual();
      setPage(1);
      await load(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء المبيعة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">المبيعات</h1>
        <div className="flex items-center gap-2">
          <NativeSelect
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            className="w-40"
          >
            <option value="">كل الحالات</option>
            <option value="DRAFT">مسودة</option>
            <option value="PENDING_PAYMENT">بانتظار الدفع</option>
            <option value="PAID">مدفوعة</option>
            <option value="CANCELLED">ملغاة</option>
            <option value="REFUNDED">مسترجعة</option>
            <option value="REVOKED">موقوفة</option>
          </NativeSelect>
          <NativeSelect
            value={kindFilter}
            onChange={(e) => { setKindFilter(e.target.value); setPage(1); }}
            className="w-36"
          >
            <option value="">كل الأنواع</option>
            <option value="PURCHASE">شراء</option>
            <option value="RENEWAL">تجديد</option>
            <option value="GIFT">هدية</option>
          </NativeSelect>
          <Button size="sm" onClick={() => void openManual()}>إضافة مبيعة</Button>
        </div>
      </div>

      {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

      {orders === null ? (
        <div className="animate-pulse rounded-xl border p-8" />
      ) : orders.length === 0 ? (
        <div className="rounded-xl border p-8 text-center text-muted-foreground">
          لا توجد طلبات مطابقة.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50">
              <tr>
                <th className="p-3 text-right font-medium">رقم الطلب</th>
                <th className="p-3 text-right font-medium">المشتري</th>
                <th className="p-3 text-right font-medium">الدورة</th>
                <th className="p-3 text-right font-medium">المقاعد</th>
                <th className="p-3 text-right font-medium">الإجمالي</th>
                <th className="p-3 text-right font-medium">الحالة</th>
                <th className="p-3 text-right font-medium">التاريخ</th>
                <th className="p-3 text-right font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr
                  key={order.id}
                  className="cursor-pointer border-b transition-colors hover:bg-muted/30"
                  onClick={() => setSelected(order)}
                >
                  <td className="p-3 font-mono text-xs">{order.number}</td>
                  <td className="p-3">{order.customer.name}</td>
                  <td className="p-3">{order.course.title}</td>
                  <td className="p-3 text-center">{order.quantity}</td>
                  <td className="p-3">{formatSar(order.totalHalalas)}</td>
                  <td className="p-3">
                    <div className="flex flex-wrap items-center gap-1">
                      <Badge variant={STATUS_VARIANT[order.status] ?? 'outline'}>
                        {STATUS_LABEL[order.status] ?? order.status}
                      </Badge>
                      {order.kind === 'GIFT' ? <Badge variant="secondary">هدية</Badge> : null}
                    </div>
                  </td>
                  <td className="p-3 text-xs">{formatDate(order.createdAt)}</td>
                  <td className="p-3" onClick={(e) => e.stopPropagation()}>
                    {isUnpaid(order.status) ? (
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => void action(order.id, 'confirm-payment', {})}
                      >
                        تأكيد الدفع
                      </Button>
                    ) : order.status === 'PAID' && order.kind !== 'GIFT' && order.invoiceNumber ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void downloadInvoice(order.id, order.invoiceNumber!)}
                      >
                        الفاتورة
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <div className="flex justify-center gap-2">
          {page > 1 ? (
            <Button size="sm" variant="outline" onClick={() => setPage(page - 1)}>السابق</Button>
          ) : null}
          <span className="py-2 text-sm text-muted-foreground">صفحة {page} من {totalPages}</span>
          {page < totalPages ? (
            <Button size="sm" variant="outline" onClick={() => setPage(page + 1)}>التالي</Button>
          ) : null}
        </div>
      ) : null}

      {/* Detail modal */}
      {selected ? (
        <Modal
          title={`الطلب ${selected.number}`}
          onClose={() => setSelected(null)}
          footer={
            <div className="flex flex-wrap gap-2">
              {isUnpaid(selected.status) ? (
                <>
                  <Button
                    disabled={busy}
                    onClick={() => void action(selected.id, 'confirm-payment', {
                      paymentNote: confirmNote || undefined,
                      receiptRef: confirmRef || undefined,
                    })}
                  >
                    تأكيد الدفع النقدي
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void action(selected.id, 'cancel', { reason: 'إلغاء إداري' })}
                  >
                    إلغاء
                  </Button>
                </>
              ) : null}
              {selected.status === 'PAID' ? (
                <>
                  {selected.invoiceNumber && selected.kind !== 'GIFT' ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => void downloadInvoice(selected.id, selected.invoiceNumber!)}
                    >
                      تنزيل الفاتورة
                    </Button>
                  ) : null}
                  {selected.kind !== 'GIFT' ? (
                    <Button
                      variant="destructive"
                      disabled={busy || !refundReason.trim()}
                      onClick={() => void action(selected.id, 'refund', { refundReason })}
                    >
                      ردّ المبلغ
                    </Button>
                  ) : null}
                  <Button
                    variant="destructive"
                    disabled={busy || !revokeReason.trim()}
                    onClick={() => void action(selected.id, 'revoke-access', { reason: revokeReason })}
                  >
                    إيقاف الوصول
                  </Button>
                </>
              ) : null}
            </div>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><span className="font-medium">المشتري:</span> {selected.customer.name}</div>
              <div><span className="font-medium">البريد:</span> {selected.customer.email}</div>
              <div><span className="font-medium">الدورة:</span> {selected.course.title}</div>
              <div><span className="font-medium">النوع:</span> {KIND_LABEL[selected.kind]}</div>
              <div><span className="font-medium">المقاعد:</span> {selected.quantity}</div>
              <div><span className="font-medium">المدة:</span> {selected.periodMonths} أشهر</div>
              <div><span className="font-medium">سعر المقعد:</span> {formatSar(selected.unitPriceHalalas)}</div>
              <div><span className="font-medium">الضريبة (15%):</span> {formatSar(selected.vatAmountHalalas)}</div>
              <div><span className="font-medium">الإجمالي:</span> {formatSar(selected.totalHalalas)}</div>
              <div>
                <span className="font-medium">الفاتورة:</span>{' '}
                {selected.invoiceNumber ?? '—'}
              </div>
            </div>

            {selected.paymentNote ? (
              <div className="rounded-lg bg-muted p-3 text-sm">
                <span className="font-medium">ملاحظة الدفع:</span> {selected.paymentNote}
              </div>
            ) : null}
            {selected.receiptRef ? (
              <div className="rounded-lg bg-muted p-3 text-sm">
                <span className="font-medium">مرجع الاستلام:</span> {selected.receiptRef}
              </div>
            ) : null}

            {/* Seats */}
            <div>
              <h3 className="mb-2 text-sm font-bold">مقاعد التعلم</h3>
              <div className="space-y-1">
                {selected.seats.map((seat) => (
                  <div key={seat.id} className="flex items-center justify-between rounded-lg border p-2 text-sm">
                    <span>{seat.learnerName}</span>
                    <span className="text-xs text-muted-foreground">
                      {selected.status === 'PAID' ? formatDate(seat.accessExpiresAt) : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Action inputs */}
            {isUnpaid(selected.status) ? (
              <div className="space-y-2 border-t pt-3">
                <Field label="ملاحظة الدفع (اختياري)">
                  <Input
                    value={confirmNote}
                    onChange={(e) => setConfirmNote(e.target.value)}
                    placeholder="مثال: استلام نقدي في المقر"
                  />
                </Field>
                <Field label="مرجع الاستلام (اختياري)">
                  <Input
                    value={confirmRef}
                    onChange={(e) => setConfirmRef(e.target.value)}
                    placeholder="مثال: RCP-001"
                  />
                </Field>
              </div>
            ) : null}
            {selected.status === 'PAID' ? (
              <div className="space-y-2 border-t pt-3">
                {selected.kind !== 'GIFT' ? (
                  <Field label="سبب ردّ المبلغ">
                    <Input
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder="مثال: طلب المشتري"
                    />
                  </Field>
                ) : null}
                <Field label="سبب إيقاف الوصول دون ردّ المبلغ">
                  <Input
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    placeholder="مثال: سياسة الاستخدام"
                  />
                </Field>
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {/* Manual order modal */}
      {manualOpen ? (
        <Modal
          title="إضافة مبيعة"
          onClose={closeManual}
          footer={
            <Button
              disabled={busy || !manualCustomerId || !manualCourseId || manualSeats.length === 0}
              onClick={() => void submitManual()}
            >
              {busy ? 'جارٍ الحفظ...' : 'تأكيد المبيعة'}
            </Button>
          }
        >
          <div className="space-y-3">
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">نوع التسجيل</legend>
              {MANUAL_MODES.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm"
                >
                  <input
                    type="radio"
                    name="manual-mode"
                    value={option.value}
                    checked={manualMode === option.value}
                    onChange={() => setManualMode(option.value)}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium">{option.label}</span>
                    <span className="block text-xs text-muted-foreground">{option.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <Field label="المشتري">
              <NativeSelect
                value={manualCustomerId}
                onChange={(e) => setManualCustomerId(e.target.value)}
              >
                <option value="">— اختر المشتري —</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name} ({customer.email})
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="الدورة">
              <NativeSelect
                value={manualCourseId}
                onChange={(e) => setManualCourseId(e.target.value)}
              >
                <option value="">— اختر الدورة —</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>{course.title}</option>
                ))}
              </NativeSelect>
            </Field>
            {manualCustomerId ? (
              <div className="space-y-1">
                <p className="text-sm font-medium">ملفات التعلم (المقاعد)</p>
                {manualLearners.length === 0 ? (
                  <p className="text-sm text-muted-foreground">لا توجد ملفات تعلم لهذا المشتري.</p>
                ) : (
                  manualLearners.map((learner) => (
                    <label key={learner.id} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                      <input
                        type="checkbox"
                        checked={manualSeats.includes(learner.id)}
                        onChange={(e) => setManualSeats(
                          e.target.checked
                            ? [...manualSeats, learner.id]
                            : manualSeats.filter((id) => id !== learner.id),
                        )}
                      />
                      <span>{learner.name}</span>
                      {learner.grade ? (
                        <span className="text-xs text-muted-foreground">({learner.grade})</span>
                      ) : null}
                    </label>
                  ))
                )}
              </div>
            ) : null}
            {manualMode === 'GIFT' ? (
              <Field label="مدة إتاحة الهدية (بالأشهر)" hint="اتركها فارغة لاستخدام مدة الدورة.">
                <Input
                  value={manualPeriodMonths}
                  onChange={(e) => setManualPeriodMonths(e.target.value)}
                  placeholder={courses.find((c) => c.id === manualCourseId)?.directPeriodMonths
                    ? String(courses.find((c) => c.id === manualCourseId)?.directPeriodMonths)
                    : 'مثال: 3'}
                />
              </Field>
            ) : null}
            {(manualMode === 'PAID' || manualMode === 'GIFT') ? (
              <Field label={manualMode === 'GIFT' ? 'ملاحظة الهدية (اختياري)' : 'ملاحظة الدفع (اختياري)'}>
                <Input
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder={manualMode === 'GIFT' ? 'مثال: هدية أصحاب المصلحة' : 'مثال: استلام نقدي في المقر'}
                />
              </Field>
            ) : null}
            {manualMode === 'PAID' ? (
              <Field label="مرجع الاستلام (اختياري)">
                <Input
                  value={manualReceiptRef}
                  onChange={(e) => setManualReceiptRef(e.target.value)}
                  placeholder="مثال: RCP-001"
                />
              </Field>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
