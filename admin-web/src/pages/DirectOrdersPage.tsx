import { useCallback, useEffect, useState } from 'react';
import { api, apiDownload } from '../api/client';
import {
  Badge, Button, Modal, NativeSelect, Input, Field,
} from '../components/ui';

type DirectOrderDto = {
  id: string;
  number: string;
  status: 'PENDING_PAYMENT' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'REVOKED';
  kind: 'PURCHASE' | 'RENEWAL';
  quantity: number;
  unitPriceHalalas: number;
  vatBasisPoints: number;
  vatAmountHalalas: number;
  totalHalalas: number;
  periodMonths: number;
  paymentMethod: 'CASH';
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
  PENDING_PAYMENT: 'بانتظار الدفع',
  PAID: 'مدفوعة',
  CANCELLED: 'ملغاة',
  REFUNDED: 'مسترجعة',
  REVOKED: 'موقوفة',
};

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  PENDING_PAYMENT: 'secondary',
  PAID: 'default',
  CANCELLED: 'outline',
  REFUNDED: 'destructive',
  REVOKED: 'destructive',
};

const KIND_LABEL: Record<string, string> = {
  PURCHASE: 'شراء',
  RENEWAL: 'تجديد',
};

function formatSar(halalas: number): string {
  return `${(halalas / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ر.س`;
}

function formatDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('ar-SA') : '—';
}

export function DirectOrdersPage() {
  const [orders, setOrders] = useState<DirectOrderDto[] | null>(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<DirectOrderDto | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmRef, setConfirmRef] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [revokeReason, setRevokeReason] = useState('');

  const load = useCallback(async () => {
    try {
      const query = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (status) query.set('status', status);
      const result = await api<{ items: DirectOrderDto[]; totalPages: number }>(
        `/storefront/admin/orders?${query.toString()}`,
      );
      setOrders(result.items);
      setTotalPages(result.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الطلبات.');
    }
  }, [page, status]);

  useEffect(() => { void load(); }, [load]);

  const openDetail = (order: DirectOrderDto) => {
    // Reset all action inputs so a previous order's note/reference/reason
    // never bleeds into this one's financial and audit records.
    setSelected(order);
    setConfirmNote('');
    setConfirmRef('');
    setRefundReason('');
    setRevokeReason('');
  };

  const closeDetail = () => {
    setSelected(null);
    setConfirmNote('');
    setConfirmRef('');
    setRefundReason('');
    setRevokeReason('');
  };

  const action = async (orderId: string, path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/storefront/admin/orders/${orderId}/${path}`, {
        method: 'POST',
        ...(body ? { body } : {}),
      });
      closeDetail();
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">المبيعات المباشرة</h1>
        <NativeSelect
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="w-40"
        >
          <option value="">كل الحالات</option>
          <option value="PENDING_PAYMENT">بانتظار الدفع</option>
          <option value="PAID">مدفوعة</option>
          <option value="CANCELLED">ملغاة</option>
          <option value="REFUNDED">مسترجعة</option>
          <option value="REVOKED">موقوفة</option>
        </NativeSelect>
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
                  onClick={() => openDetail(order)}
                >
                  <td className="p-3 font-mono text-xs">{order.number}</td>
                  <td className="p-3">{order.customer.name}</td>
                  <td className="p-3">{order.course.title}</td>
                  <td className="p-3 text-center">{order.quantity}</td>
                  <td className="p-3">{formatSar(order.totalHalalas)}</td>
                  <td className="p-3">
                    <Badge variant={STATUS_VARIANT[order.status] ?? 'outline'}>
                      {STATUS_LABEL[order.status] ?? order.status}
                    </Badge>
                  </td>
                  <td className="p-3 text-xs">{formatDate(order.createdAt)}</td>
                  <td className="p-3" onClick={(e) => e.stopPropagation()}>
                    {order.status === 'PENDING_PAYMENT' ? (
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => void action(order.id, 'confirm-payment', {})}
                      >
                        تأكيد الدفع
                      </Button>
                    ) : order.status === 'PAID' && order.invoiceNumber ? (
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
          onClose={closeDetail}
          footer={
            <div className="flex flex-wrap gap-2">
              {selected.status === 'PENDING_PAYMENT' ? (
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
                  {selected.invoiceNumber ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => void downloadInvoice(selected.id, selected.invoiceNumber!)}
                    >
                      تنزيل الفاتورة
                    </Button>
                  ) : null}
                  <Button
                    variant="destructive"
                    disabled={busy || !refundReason.trim()}
                    onClick={() => void action(selected.id, 'refund', { refundReason })}
                  >
                    استرجاع
                  </Button>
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
            {selected.status === 'PENDING_PAYMENT' ? (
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
                <Field label="سبب الاسترجاع">
                  <Input
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="مثال: طلب المشتري"
                  />
                </Field>
                <Field label="سبب إيقاف الوصول (بلا استرجاع)">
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
    </div>
  );
}
