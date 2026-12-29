import { useState, type FormEvent } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import { AuthCard } from './AuthCard';
import { AuthField, authSubmitClass } from './AuthField';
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
    <AuthCard icon={KeyRound} title="نسيت كلمة المرور؟" description="أدخل بريدك وسنرسل رابط إعادة التعيين.">
      {sent ? (
          <div role="status" className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
            إذا كان البريد مسجلاً لدينا فستصلك رسالة برابط إعادة التعيين خلال دقائق.
          </div>
        ) : (
          <form className="space-y-4" onSubmit={(event) => void submit(event)}>
            <AuthField
              label="البريد الإلكتروني"
              icon={Mail}
              dir="ltr"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || !email.trim()}
              className={authSubmitClass}
            >
              {busy ? 'جارٍ الإرسال...' : 'إرسال رابط الإعادة'}
            </button>
          </form>
        )}
      <div className="text-center">
          <PublicLink href="/individuals/login" rel="nofollow" className="text-sm font-semibold text-indigo-700 hover:underline">
            ← العودة للدخول
          </PublicLink>
        </div>
    </AuthCard>
  );
}
