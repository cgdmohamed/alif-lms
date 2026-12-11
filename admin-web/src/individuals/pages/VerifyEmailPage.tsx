import { useEffect, useState } from 'react';
import { storeApi, getCustomerSession } from '../api';
import { navigate } from '../IndividualsApp';

export function VerifyEmailPage({ token }: { token: string }) {
  const [state, setState] = useState<'pending' | 'done' | 'error' | 'no-token'>(token ? 'pending' : 'no-token');
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    storeApi<void>('/storefront/auth/verify-email', { method: 'POST', body: { token }, auth: false })
      .then(() => { if (active) { setState('done'); navigate('/individuals/orders'); } })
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
            <button
              type="button"
              onClick={() => navigate('/individuals/orders')}
              className="mt-4 rounded-lg bg-[#4f46e5] px-6 py-2 text-sm font-medium text-white"
            >
              الذهاب لطلباتي
            </button>
          </>
        )}
        {message && state !== 'error' ? <p className="mt-3 text-sm text-[#4f46e5]">{message}</p> : null}
      </div>
    </div>
  );
}
