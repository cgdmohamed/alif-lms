import { useState, type FormEvent } from 'react';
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
    <div className="mx-auto max-w-md">
      <div className="rounded-2xl bg-white p-8 shadow-sm">
        <h1 className="text-center text-xl font-bold text-[#1e1b4b]">تعيين كلمة مرور جديدة</h1>

        <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="كلمة المرور الجديدة (8 أحرف على الأقل)"
            dir="ltr"
            className="w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 text-[#1e1b4b] outline-none focus:border-[#4f46e5]"
            disabled={busy}
          />
          {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
          <button
            type="submit"
            disabled={busy || !token || newPassword.length < 8}
            className="w-full rounded-xl bg-[#4f46e5] py-3 text-center text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? 'جارٍ الحفظ...' : 'حفظ كلمة المرور'}
          </button>
        </form>
      </div>
    </div>
  );
}
