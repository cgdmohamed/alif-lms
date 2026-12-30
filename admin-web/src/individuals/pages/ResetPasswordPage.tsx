import { useState, type FormEvent } from 'react';
import { KeyRound, LockKeyhole } from 'lucide-react';
import { AuthCard } from './AuthCard';
import { AuthField, authSubmitClass } from './AuthField';
import { storeApi } from '../api';
import { navigate } from '../IndividualsApp';

export function ResetPasswordPage({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !token || newPassword.length < 8) return;
    setBusy(true);
    setError(null);
    try {
      await storeApi<void>('/storefront/auth/reset-password', {
        method: 'POST', body: { token, newPassword }, auth: false,
      });
      navigate('/individuals/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'رابط غير صالح أو منتهي.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard icon={KeyRound} title="تعيين كلمة مرور جديدة">
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <AuthField
            label="كلمة المرور الجديدة"
            icon={LockKeyhole}
            dir="ltr"
            hint="8 أحرف على الأقل"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={busy}
          />
          {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
          <button
            type="submit"
            disabled={busy || !token || newPassword.length < 8}
            className={authSubmitClass}
          >
            {busy ? 'جارٍ الحفظ...' : 'حفظ كلمة المرور'}
          </button>
        </form>
    </AuthCard>
  );
}
