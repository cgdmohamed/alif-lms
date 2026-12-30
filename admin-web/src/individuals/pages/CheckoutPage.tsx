import { useEffect, useState } from 'react';
import {
  storeApi, getCustomerSession, formatHalalas,
  type StorefrontCourse, type LearnerProfile, type DirectOrder,
} from '../api';
import { navigate } from '../IndividualsApp';
import { PublicLink } from '../../public/PublicLink';

type SeatInput = { learnerProfileId?: string; name?: string; grade?: string };

export function CheckoutPage({ courseId }: { courseId: string; onAuth: () => void }) {
  const [course, setCourse] = useState<StorefrontCourse | null>(null);
  const [profiles, setProfiles] = useState<LearnerProfile[] | null>(null);
  const [seats, setSeats] = useState<SeatInput[]>([{ name: '', grade: '' }]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<DirectOrder | null>(null);

  const session = getCustomerSession();

  useEffect(() => {
    if (!session) {
      navigate('/individuals/login');
      return;
    }
    if (!session.customer.emailVerifiedAt) {
      navigate('/individuals/verify-email');
      return;
    }
    let active = true;
    Promise.all([
      storeApi<StorefrontCourse>(`/storefront/catalog/courses/${courseId}`),
      storeApi<LearnerProfile[]>('/storefront/me/learner-profiles'),
    ])
      .then(([c, p]) => { if (active) { setCourse(c); setProfiles(p); } })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الشراء.'); });
    return () => { active = false; };
  }, [courseId, session]);

  if (!session || !course || !profiles) {
    return (
      <div className="mx-auto max-w-2xl">
        {error ? (
          <div className="rounded-xl bg-red-50 p-4 text-center text-sm text-red-700">{error}</div>
        ) : (
          <div className="animate-pulse rounded-xl bg-white p-8 shadow-sm" />
        )}
      </div>
    );
  }

  if (done) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
          <div className="mb-4 text-5xl">🎉</div>
          <h1 className="text-xl font-bold text-[#1e1b4b]">تم إنشاء الطلب بنجاح</h1>
          <p className="mt-2 text-sm text-[#6c757d]">
            رقم الطلب: <span className="font-bold text-[#4f46e5]">{done.number}</span>
          </p>
          <div className="mt-4 rounded-xl bg-[#eef2ff] p-4 text-sm text-[#312e81]">
            سجّل الدخول من التطبيق بحسابك واختر ملف التعلم لبدء الدروس.
            الدفع نقداً في مقر منصة ألف — بعد التأكيد من المالية ستصلك فاتورتك على بريدك.
          </div>
          <button
            type="button"
            onClick={() => navigate('/individuals/orders')}
            className="mt-6 rounded-xl bg-[#4f46e5] px-8 py-3 text-sm font-bold text-white"
          >
            الذهاب لطلباتي
          </button>
        </div>
      </div>
    );
  }

  const quantity = seats.length;
  // The seat price already includes VAT.
  const total = course.pricing.unitPriceHalalas * quantity;
  const vat = Math.round(total * course.pricing.vatBasisPoints / (10_000 + course.pricing.vatBasisPoints));
  const subtotal = total - vat;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const cleanedSeats = seats.map((seat) => {
        if (seat.learnerProfileId) return { learnerProfileId: seat.learnerProfileId };
        return { name: seat.name?.trim(), grade: seat.grade?.trim() || undefined };
      });
      const order = await storeApi<DirectOrder>('/storefront/orders', {
        method: 'POST',
        body: { courseId, seats: cleanedSeats },
      });
      setDone(order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الطلب. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PublicLink href={`/individuals/courses/${courseId}`} className="inline-block text-sm text-[#6c757d]">
        ← العودة للدورة
      </PublicLink>

      <div className="rounded-2xl bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-[#1e1b4b]">إتمام الشراء</h1>
        <p className="mt-1 text-sm text-[#6c757d]">{course.title}</p>
      </div>

      {/* Seat picker */}
      <div className="rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#1e1b4b]">مقاعد التعلم</h2>
          {quantity < 10 ? (
            <button
              type="button"
              onClick={() => setSeats([...seats, { name: '', grade: '' }])}
              className="rounded-lg bg-[#eef2ff] px-3 py-1 text-sm font-medium text-[#4f46e5]"
            >
              + مقعد إضافي
            </button>
          ) : null}
        </div>

        {seats.map((seat, index) => (
          <div key={index} className="mt-4 space-y-2 rounded-xl border border-[#c7d2fe] p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#312e81]">مقعد {index + 1}</span>
              {seats.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setSeats(seats.filter((_, i) => i !== index))}
                  className="text-xs text-red-500"
                >
                  إزالة
                </button>
              ) : null}
            </div>

            {profiles.length > 0 ? (
              <select
                value={seat.learnerProfileId ?? ''}
                onChange={(e) => {
                  const value = e.target.value;
                  const next = [...seats];
                  if (value) next[index] = { learnerProfileId: value };
                  else next[index] = { name: '', grade: '' };
                  setSeats(next);
                }}
                className="w-full rounded-lg border border-[#c7d2fe] bg-white px-3 py-2 text-sm text-[#1e1b4b]"
              >
                <option value="">— ملف جديد —</option>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>{profile.name}</option>
                ))}
              </select>
            ) : null}

            {!seat.learnerProfileId ? (
              <>
                <input
                  type="text"
                  value={seat.name ?? ''}
                  onChange={(e) => {
                    const next = [...seats];
                    next[index] = { ...seat, name: e.target.value };
                    setSeats(next);
                  }}
                  placeholder="اسم الطالب"
                  className="w-full rounded-lg border border-[#c7d2fe] bg-white px-3 py-2 text-sm text-[#1e1b4b]"
                />
                <input
                  type="text"
                  value={seat.grade ?? ''}
                  onChange={(e) => {
                    const next = [...seats];
                    next[index] = { ...seat, grade: e.target.value };
                    setSeats(next);
                  }}
                  placeholder="الصف (اختياري)"
                  className="w-full rounded-lg border border-[#c7d2fe] bg-white px-3 py-2 text-sm text-[#1e1b4b]"
                />
              </>
            ) : null}
          </div>
        ))}
      </div>

      {/* Summary */}
      <div className="rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-[#1e1b4b]">الملخص المالي</h2>
        <div className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between text-[#6c757d]">
            <span>سعر المقعد الواحد (شامل الضريبة)</span>
            <span>{formatHalalas(course.pricing.unitPriceHalalas)}</span>
          </div>
          <div className="flex justify-between text-[#6c757d]">
            <span>عدد المقاعد</span>
            <span>{quantity}</span>
          </div>
          <div className="flex justify-between text-[#6c757d]">
            <span>المجموع قبل الضريبة</span>
            <span>{formatHalalas(subtotal)}</span>
          </div>
          <div className="flex justify-between text-[#6c757d]">
            <span>ضريبة القيمة المضافة (15%)</span>
            <span>{formatHalalas(vat)}</span>
          </div>
          <div className="border-t border-[#c7d2fe] pt-2" />
          <div className="flex justify-between text-lg font-bold text-[#4f46e5]">
            <span>الإجمالي</span>
            <span>{formatHalalas(total)}</span>
          </div>
        </div>

        <div className="mt-4 rounded-lg bg-[#eef2ff] p-3 text-center text-xs text-[#312e81]">
          الدفع نقداً في مقر منصة ألف — بعد التأكيد من المالية ستصلك فاتورتك على بريدك.
        </div>

        {error ? <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || seats.some((s) => !s.learnerProfileId && !s.name?.trim())}
          className="mt-4 w-full rounded-xl bg-[#4f46e5] py-3 text-center text-lg font-bold text-white transition-colors hover:bg-[#312e81] disabled:opacity-50"
        >
          {busy ? 'جارٍ الإنشاء...' : 'إنشاء الطلب'}
        </button>
      </div>
    </div>
  );
}
