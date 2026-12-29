import { useState, type FormEvent } from 'react';
import { LockKeyhole, Mail, UserRound } from 'lucide-react';
import { AuthField, authSubmitClass } from './AuthField';
import {
  storeApi, saveCustomerSession,
  type CustomerSession,
} from '../api';
import { navigate } from '../IndividualsApp';
import { PublicLink } from '../../public/PublicLink';

export function SignupForm({ onAuth }: { onAuth: () => void }) {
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
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <AuthField
            label="الاسم الكامل"
            icon={UserRound}
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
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
            hint="8 أحرف على الأقل"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />

          <div className="flex items-center gap-3 rounded-xl bg-indigo-50/60 p-3 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              aria-labelledby="signup-consent"
              className="size-5 shrink-0 cursor-pointer accent-indigo-600"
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

          {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}

          <button
            type="submit"
            disabled={busy || !canSubmit}
            className={authSubmitClass}
          >
            {busy ? 'جارٍ الإنشاء...' : 'إنشاء الحساب'}
          </button>
        </form>
  );
}
