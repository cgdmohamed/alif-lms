import { useEffect, useState } from 'react';
import { storeApi, getCustomerSession, saveCustomerSession } from '../api';
import { navigate } from '../IndividualsApp';
import { PublicLink } from '../../public/PublicLink';

export function VerifyEmailPage({ token }: { token: string }) {
  const [state, setState] = useState<'pending' | 'done' | 'error' | 'no-token'>(token ? 'pending' : 'no-token');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    storeApi<void>('/storefront/auth/verify-email', { method: 'POST', body: { token }, auth: false })
      .then(async () => {
        if (!active) return;
        setState('done');
        // The 204 response doesn't carry the updated customer — fetch the
        // fresh profile and update the saved session so the checkout gate
        // (session.customer.emailVerifiedAt) passes immediately without
        // requiring a second login (review fix 1).
        try {
          const me = await storeApi<{
            customer: { id: string; email: string; name: string; emailVerifiedAt: string | null; phone: string | null };
          }>('/storefront/me');
          const current = getCustomerSession();
          if (current && me.customer) {
            saveCustomerSession({
              ...current,
              customer: { ...current.customer, emailVerifiedAt: me.customer.emailVerifiedAt },
            });
          }
        } catch {
          // The verification itself succeeded; a failed me-refresh is non-fatal.
        }
        if (active) navigate('/individuals/orders');
      })
      .catch((err) => { if (active) { setState('error'); setMessage(err instanceof Error ? err.message : 'رابط غير صالح.'); } });
    return () => { active = false; };
  }, [token]);

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
        {state === 'no-token' ? (
          <>
            <div className="mb-4 text-5xl">📧</div>
            <h1 className="text-xl font-bold text-[#1e1b4b]">تأكيد البريد الإلكتروني</h1>
            <p className="mt-3 text-sm text-[#6c757d]">
              أرسلنا رابط التأكيد إلى بريدك عند التسجيل. اضغط الرابط من بريدك، أو أعد الإرسال:
            </p>
            {getCustomerSession() ? (
              <button
                type="button"
                onClick={() => {
                  const session = getCustomerSession();
                  if (!session) return;
                  void storeApi<void>('/storefront/auth/resend-verification', { method: 'POST' })
                    .then(() => setMessage('تم إرسال رابط التأكيد.'))
                    .catch((err) => setMessage(err instanceof Error ? err.message : 'تعذر الإرسال.'));
                }}
                className="mt-4 rounded-lg bg-[#4f46e5] px-6 py-2 text-sm font-medium text-white"
              >
                إعادة إرسال الرابط
              </button>
            ) : null}
          </>
        ) : state === 'pending' ? (
          <>
            <div className="mb-4 text-5xl">⏳</div>
            <p className="text-sm text-[#6c757d]">جارٍ التحقق من الرابط...</p>
          </>
        ) : state === 'done' ? (
          <>
            <div className="mb-4 text-5xl">✅</div>
            <p className="text-sm text-[#2b8a3e]">تم تأكيد بريدك بنجاح! جارٍ التوجيه...</p>
          </>
        ) : (
          <>
            <div className="mb-4 text-5xl">❌</div>
            <p className="text-sm text-red-600">{message ?? 'رابط غير صالح أو منتهي.'}</p>
            <PublicLink
              href="/individuals/orders"
              rel="nofollow"
              className="mt-4 inline-block rounded-lg bg-[#4f46e5] px-6 py-2 text-sm font-medium text-white"
            >
              الذهاب لطلباتي
            </PublicLink>
          </>
        )}
        {message && state !== 'error' ? <p className="mt-3 text-sm text-[#4f46e5]">{message}</p> : null}
      </div>
    </div>
  );
}
