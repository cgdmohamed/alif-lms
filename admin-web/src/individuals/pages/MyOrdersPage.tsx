import { useEffect, useState } from 'react';
import {
  storeApi, storeDownload, getCustomerSession, formatHalalas,
  type DirectOrder, type LearnerProfile,
} from '../api';
import { navigate } from '../IndividualsApp';

const STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: 'بانتظار الدفع',
  PAID: 'مدفوعة',
  CANCELLED: 'ملغاة',
  REFUNDED: 'مسترجعة',
  REVOKED: 'موقوفة',
};

const STATUS_COLOR: Record<string, string> = {
  PENDING_PAYMENT: 'bg-amber-100 text-amber-800',
  PAID: 'bg-green-100 text-green-800',
  CANCELLED: 'bg-gray-100 text-gray-600',
  REFUNDED: 'bg-red-100 text-red-700',
  REVOKED: 'bg-red-100 text-red-700',
};

export function MyOrdersPage() {
  const [orders, setOrders] = useState<DirectOrder[] | null>(null);
  const [profiles, setProfiles] = useState<LearnerProfile[]>([]);
  const [error, setError] = useState<string | null>(null);

  const session = getCustomerSession();

  useEffect(() => {
    if (!session) {
      navigate('/individuals/login');
      return;
    }
    let active = true;
    Promise.all([
      storeApi<{ items: DirectOrder[] }>('/storefront/orders'),
      storeApi<LearnerProfile[]>('/storefront/me/learner-profiles'),
    ])
      .then(([ordersResult, profilesResult]) => {
        if (active) { setOrders(ordersResult.items); setProfiles(profilesResult); }
      })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'تعذر تحميل الطلبات.'); });
    return () => { active = false; };
  }, [session]);

  if (!session) return null;

  const downloadInvoice = async (orderId: string, invoiceNumber: string) => {
    try {
      const blob = await storeDownload(`/storefront/orders/${orderId}/invoice.pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoice-${invoiceNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تنزيل الفاتورة.');
    }
  };

  const renewOrder = async (courseId: string, profileId: string) => {
    try {
      await storeApi<DirectOrder>('/storefront/orders/renewal', {
        method: 'POST',
        body: { courseId, seats: [{ learnerProfileId: profileId }] },
      });
      const fresh = await storeApi<{ items: DirectOrder[] }>('/storefront/orders');
      setOrders(fresh.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء طلب التجديد.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-[#1e1b4b]">طلباتي</h1>
        <button
          type="button"
          onClick={() => navigate('/individuals')}
          className="rounded-lg bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white"
        >
          تصفح الدورات
        </button>
      </div>

      {/* Learner profiles summary */}
      {profiles.length > 0 ? (
        <div className="rounded-xl bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-[#1e1b4b]">ملفات التعلم</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {profiles.map((profile) => (
              <span key={profile.id} className="rounded-full bg-[#eef2ff] px-3 py-1 text-xs text-[#312e81]">
                {profile.name}{profile.grade ? ` · ${profile.grade}` : ''}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

      {orders === null && !error ? (
        <div className="animate-pulse rounded-xl bg-white p-8 shadow-sm" />
      ) : null}

      {orders && orders.length === 0 ? (
        <div className="rounded-xl bg-white p-8 text-center text-[#6c757d]">
          <p className="text-lg">لا توجد طلبات بعد.</p>
          <p className="mt-2 text-sm">تصفح الدورات المتاحة وابدأ التعلم!</p>
        </div>
      ) : null}

      {orders && orders.length > 0 ? (
        <div className="space-y-4">
          {orders.map((order) => (
            <div key={order.id} className="rounded-2xl bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-lg font-bold text-[#1e1b4b]">{order.course.title}</span>
                  {order.kind === 'RENEWAL' ? (
                    <span className="mr-2 rounded-full bg-[#eef2ff] px-2 py-0.5 text-xs text-[#312e81]">تجديد</span>
                  ) : null}
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-medium ${STATUS_COLOR[order.status] ?? 'bg-gray-100'}`}>
                  {STATUS_LABEL[order.status] ?? order.status}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-sm text-[#6c757d] md:grid-cols-4">
                <div><span className="font-medium">رقم الطلب:</span> {order.number}</div>
                <div><span className="font-medium">الإجمالي:</span> {formatHalalas(order.totalHalalas)}</div>
                <div><span className="font-medium">المدة:</span> {order.periodMonths} أشهر</div>
                <div>
                  <span className="font-medium">الفاتورة:</span>{' '}
                  {order.invoiceNumber ?? '—'}
                </div>
              </div>

              {/* Seats */}
              <div className="mt-4">
                <h3 className="text-xs font-bold text-[#6c757d]">المقاعد</h3>
                <div className="mt-1 space-y-1">
                  {order.seats.map((seat) => (
                    <div key={seat.id} className="flex items-center justify-between rounded-lg bg-[#eef2ff] px-3 py-2 text-sm">
                      <span className="text-[#1e1b4b]">{seat.learnerName}</span>
                      <span className="text-xs text-[#6c757d]">
                        {order.status === 'PAID'
                          ? `حتى ${new Date(seat.accessExpiresAt).toLocaleDateString('ar-SA')}`
                          : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Actions */}
              <div className="mt-4 flex flex-wrap gap-2">
                {order.status === 'PAID' && order.invoiceNumber ? (
                  <button
                    type="button"
                    onClick={() => void downloadInvoice(order.id, order.invoiceNumber!)}
                    className="rounded-lg bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white"
                  >
                    تنزيل الفاتورة
                  </button>
                ) : null}
                {order.status === 'PAID' ? (
                  <button
                    type="button"
                    onClick={() => void renewOrder(order.course.id, order.seats[0]?.learnerProfileId ?? profiles[0]?.id ?? '')}
                    className="rounded-lg border border-[#4f46e5] px-4 py-2 text-sm font-medium text-[#4f46e5]"
                  >
                    تجديد الوصول
                  </button>
                ) : null}
                {order.status === 'PENDING_PAYMENT' ? (
                  <span className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    الدفع نقداً في مقر منصة ألف — سيُفعّل الوصول فور التأكيد
                  </span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
