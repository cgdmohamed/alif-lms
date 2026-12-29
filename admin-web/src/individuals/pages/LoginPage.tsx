import { useState, type FormEvent } from 'react';
import { LockKeyhole, Mail } from 'lucide-react';
import { AuthField, authSubmitClass } from './AuthField';
import { storeApi, saveCustomerSession, type CustomerSession, type LearnerProfile } from '../api';
import { navigate } from '../IndividualsApp';
import { PublicLink } from '../../public/PublicLink';

export function LoginForm({ onAuth }: { onAuth: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [linkSent, setLinkSent] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    setError(null);
    setLinkSent(false);
    try {
      if (!password) {
        // Same reply whether or not the email exists, so accounts cannot be probed.
        await storeApi<{ sent: true }>('/storefront/auth/forgot-password', {
          method: 'POST', body: { email: email.trim().toLowerCase() }, auth: false,
        });
        setLinkSent(true);
        return;
      }
      const result = await storeApi<{
        session: CustomerSession;
        profiles: LearnerProfile[];
      }>('/auth/individual/login', { method: 'POST', body: { email: email.trim().toLowerCase(), password }, auth: false });
      saveCustomerSession(result.session);
      onAuth();
      const next = new URLSearchParams(window.location.search).get('next');
      navigate(next?.startsWith('/individuals/checkout/') ? next : '/individuals/orders');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'الإيميل أو كلمة المرور غير صحيحة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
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
          <AuthField
            label="كلمة المرور"
            icon={LockKeyhole}
            dir="ltr"
            type="password"
            autoComplete="current-password"
            hint="أول دخول بدون كلمة مرور؟ اتركها فارغة وسنرسل لك رابطاً."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />

          {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

          {linkSent ? <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">إذا كان البريد مسجلاً لدينا فستصلك رسالة برابط لإكمال الدخول.</p> : null}

          <button
            type="submit"
            disabled={busy || !email.trim()}
            className={authSubmitClass}
          >
            {busy ? 'جارٍ الدخول...' : !password && email.trim() ? 'أرسل رابط الدخول' : 'دخول'}
          </button>
        </form>
        <div className="mt-5 text-center">
          <PublicLink href="/individuals/forgot-password" rel="nofollow" className="text-sm font-semibold text-indigo-700 hover:underline">
            نسيت كلمة المرور؟
          </PublicLink>
        </div>
    </>
  );
}
