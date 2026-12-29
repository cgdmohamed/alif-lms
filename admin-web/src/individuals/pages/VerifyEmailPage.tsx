import { useEffect, useState } from 'react';
import { CircleCheck, CircleX, LoaderCircle, Mail } from 'lucide-react';
import { authCardClass } from './AuthCard';
import { authSubmitClass } from './AuthField';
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
    <div className={`${authCardClass} text-center`}>
        {state === 'no-token' ? (
          <>
            <Mail className="mx-auto mb-4 size-12 text-indigo-600" aria-hidden />
            <h1 className="text-2xl font-extrabold text-indigo-950">تأكيد البريد الإلكتروني</h1>
            <p className="mt-3 text-sm text-slate-500">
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
                className={`${authSubmitClass} mt-5`}
              >
                إعادة إرسال الرابط
              </button>
            ) : null}
          </>
        ) : state === 'pending' ? (
          <>
            <LoaderCircle className="mx-auto mb-4 size-12 text-indigo-600 motion-safe:animate-spin" aria-hidden />
            <p className="text-sm text-slate-500">جارٍ التحقق من الرابط...</p>
          </>
        ) : state === 'done' ? (
          <>
            <CircleCheck className="mx-auto mb-4 size-12 text-green-600" aria-hidden />
            <p className="text-sm text-[#2b8a3e]">تم تأكيد بريدك بنجاح! جارٍ التوجيه...</p>
          </>
        ) : (
          <>
            <CircleX className="mx-auto mb-4 size-12 text-red-600" aria-hidden />
            <p className="text-sm text-red-600">{message ?? 'رابط غير صالح أو منتهي.'}</p>
            <PublicLink
              href="/individuals/orders"
              rel="nofollow"
              className={`${authSubmitClass} mt-5`}
            >
              الذهاب لطلباتي
            </PublicLink>
          </>
        )}
        {message && state !== 'error' ? <p className="mt-3 text-sm text-[#4f46e5]">{message}</p> : null}
    </div>
  );
}
