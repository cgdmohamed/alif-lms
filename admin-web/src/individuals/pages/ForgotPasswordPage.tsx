import { useState, type FormEvent } from 'react';
import { storeApi } from '../api';
import { PublicLink } from '../../public/PublicLink';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    try {
      // Enumeration-safe: always 200 regardless of whether the email exists.
      await storeApi<{ sent: true }>('/storefront/auth/forgot-password', {
        method: 'POST', body: { email: email.trim().toLowerCase() }, auth: false,
      });
      setSent(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-2xl bg-white p-8 shadow-sm">
        <h1 className="text-center text-xl font-bold text-[#1e1b4b]">نسيت كلمة المرور؟</h1>
        <p className="mt-2 text-center text-sm text-[#6c757d]">
          أدخل بريدك وسنرسل رابط إعادة التعيين.
        </p>

        {sent ? (
          <div className="mt-6 rounded-lg bg-green-50 p-4 text-center text-sm text-green-700">
            إذا كان البريد مسجلاً لدينا فستصلك رسالة برابط إعادة التعيين خلال دقائق.
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              dir="ltr"
              className="w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 text-[#1e1b4b] outline-none focus:border-[#4f46e5]"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || !email.trim()}
              className="w-full rounded-xl bg-[#4f46e5] py-3 text-center text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? 'جارٍ الإرسال...' : 'إرسال رابط الإعادة'}
            </button>
          </form>
        )}

        <div className="mt-4 text-center">
          <PublicLink href="/individuals/login" rel="nofollow" className="text-sm text-[#6c757d] hover:text-[#4f46e5]">
            ← العودة للدخول
          </PublicLink>
        </div>
      </div>
    </div>
  );
}
