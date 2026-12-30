import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { Button, ErrorBanner, Field, Input, errorText } from '../components/ui';

/** Opened from the emailed link, so it works without a signed-in session. */
export function ResetPasswordPage() {
  const token = new URLSearchParams(window.location.search).get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (password !== confirm) {
      setError('كلمتا المرور غير متطابقتين');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, newPassword: password }, auth: false });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="ambient-surface flex min-h-dvh items-center justify-center px-5 py-12">
      <div className="w-full max-w-md">
        <h1 className="mb-6">تعيين كلمة مرور جديدة</h1>
        {done ? (
          <p role="status">تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.</p>
        ) : (
          <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)} aria-busy={busy}>
            <Field label="كلمة المرور الجديدة" hint="8 أحرف على الأقل">
              <Input type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </Field>
            <Field label="تأكيد كلمة المرور">
              <Input type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            </Field>
            <ErrorBanner error={error} />
            <Button type="submit" size="lg" className="w-full" disabled={busy || !token}>
              {busy ? 'جارٍ الحفظ...' : 'حفظ'}
            </Button>
          </form>
        )}
        <p className="mt-4 text-center">
          <a className="text-primary underline" href="/admin">العودة إلى تسجيل الدخول</a>
        </p>
      </div>
    </main>
  );
}
