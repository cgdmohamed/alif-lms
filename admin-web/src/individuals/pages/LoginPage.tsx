import { useState, type FormEvent } from 'react';
import { storeApi, saveCustomerSession, type CustomerSession, type LearnerProfile } from '../api';
import { navigate } from '../IndividualsApp';
import { PublicLink } from '../../public/PublicLink';

export function LoginPage({ onAuth }: { onAuth: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !email.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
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
    <div className="mx-auto max-w-md">
      <div className="rounded-2xl bg-white p-8 shadow-sm">
        <h1 className="text-center text-2xl font-bold text-[#1e1b4b]">تسجيل الدخول</h1>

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
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="كلمة المرور"
            dir="ltr"
            className="w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 text-[#1e1b4b] outline-none focus:border-[#4f46e5]"
            disabled={busy}
          />

          {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

          <button
            type="submit"
            disabled={busy || !email.trim() || !password}
            className="w-full rounded-xl bg-[#4f46e5] py-3 text-center text-lg font-bold text-white transition-colors hover:bg-[#312e81] disabled:opacity-50"
          >
            {busy ? 'جارٍ الدخول...' : 'دخول'}
          </button>
        </form>

        <div className="mt-4 text-center">
          <PublicLink href="/individuals/forgot-password" rel="nofollow" className="text-sm text-[#6c757d] hover:text-[#4f46e5]">
            نسيت كلمة المرور؟
          </PublicLink>
        </div>

        <p className="mt-4 text-center text-sm text-[#6c757d]">
          لا تملك حساباً؟{' '}
          <PublicLink href="/individuals/signup" rel="nofollow" className="font-medium text-[#4f46e5]">
            أنشئ حساباً جديداً
          </PublicLink>
        </p>
      </div>
    </div>
  );
}
