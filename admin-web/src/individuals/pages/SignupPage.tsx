import { useState, type FormEvent } from 'react';
import {
  storeApi, saveCustomerSession,
  type CustomerSession,
} from '../api';
import { navigate } from '../IndividualsApp';
import { PublicLink } from '../../public/PublicLink';

export function SignupPage({ onAuth }: { onAuth: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canSubmit = name.trim().length >= 2 && email.trim().length > 3 && password.length >= 8 && termsAccepted;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const session = await storeApi<CustomerSession & { needsVerification: boolean }>(
        '/storefront/auth/signup',
        { method: 'POST', body: { email: email.trim().toLowerCase(), password, name: name.trim(), policyVersion: '2026-12-11' }, auth: false },
      );
      saveCustomerSession(session);
      onAuth();
      navigate('/individuals/verify-email');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-2xl bg-white p-8 shadow-sm">
        <h1 className="text-center text-2xl font-bold text-[#1e1b4b]">حساب جديد في «ألف للأفراد»</h1>
        <p className="mt-2 text-center text-sm text-[#6c757d]">
          سجّل لحسابك لشراء الدورات وإدارة ملفات أبنائك.
        </p>

        <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
          <input
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="الاسم الكامل"
            className="w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 text-right text-[#1e1b4b] outline-none focus:border-[#4f46e5]"
            disabled={busy}
          />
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
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="كلمة المرور (8 أحرف على الأقل)"
            dir="ltr"
            className="w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 text-[#1e1b4b] outline-none focus:border-[#4f46e5]"
            disabled={busy}
          />

          <div className="flex items-start gap-2 text-xs text-[#6c757d]">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              aria-labelledby="signup-consent"
              className="mt-1 accent-[#4f46e5]"
            />
            <span id="signup-consent">
              أوافق على{' '}
              <PublicLink href="/terms" className="text-[#4f46e5] hover:underline">
                الشروط والأحكام
              </PublicLink>
              {' '}و{' '}
              <PublicLink href="/privacy" className="text-[#4f46e5] hover:underline">
                سياسة الخصوصية
              </PublicLink>
            </span>
          </div>

          {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

          <button
            type="submit"
            disabled={busy || !canSubmit}
            className="w-full rounded-xl bg-[#4f46e5] py-3 text-center text-lg font-bold text-white transition-colors hover:bg-[#312e81] disabled:opacity-50"
          >
            {busy ? 'جارٍ الإنشاء...' : 'إنشاء الحساب'}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-[#6c757d]">
          لديك حساب بالفعل؟{' '}
          <PublicLink href="/individuals/login" rel="nofollow" className="font-medium text-[#4f46e5]">
            سجّل الدخول
          </PublicLink>
        </p>
      </div>
    </div>
  );
}
