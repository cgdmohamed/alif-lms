import { useEffect, useState, type FormEvent } from 'react';
import { storeApi } from '../api';
import { navigate } from '../IndividualsApp';

export function ActivationPage({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) setError('رابط التفعيل غير صالح.');
  }, [token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !token || newPassword.length < 8 || newPassword !== confirmPassword) return;
    setBusy(true);
    setError(null);
    try {
      await storeApi<void>('/storefront/onboarding/activate', {
        method: 'POST',
        body: { token, newPassword },
        auth: false,
      });
      setDone(true);
      setTimeout(() => navigate('/individuals/login'), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'رابط غير صالح أو منتهي.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="mx-auto max-w-md">
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
          <div className="mb-4 text-5xl">✅</div>
          <h1 className="text-xl font-bold text-[#1e1b4b]">تم تفعيل حسابك بنجاح!</h1>
          <p className="mt-2 text-sm text-[#6c757d]">جارٍ تحويلك لصفحة الدخول...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-2xl bg-white p-8 shadow-sm">
        <h1 className="text-center text-xl font-bold text-[#1e1b4b]">اختر كلمة المرور</h1>
        <p className="mt-2 text-center text-sm text-[#6c757d]">
          أنشأ فريق منصة ألف حسابك — اختر كلمة مرور لتفعيله والبدء بالتعلّم.
        </p>

        <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="كلمة المرور (8 أحرف على الأقل)"
            dir="ltr"
            className="w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 text-[#1e1b4b] outline-none focus:border-[#4f46e5]"
            disabled={busy || !token}
          />
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="أعد كتابة كلمة المرور"
            dir="ltr"
            className="w-full rounded-xl border border-[#c7d2fe] bg-white px-4 py-3 text-[#1e1b4b] outline-none focus:border-[#4f46e5]"
            disabled={busy || !token}
          />
          {newPassword !== confirmPassword && confirmPassword.length > 0 ? (
            <p className="text-sm text-red-600">كلمتا المرور غير متطابقتين.</p>
          ) : null}
          {error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
          <button
            type="submit"
            disabled={busy || !token || newPassword.length < 8 || newPassword !== confirmPassword}
            className="w-full rounded-xl bg-[#4f46e5] py-3 text-center text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? 'جارٍ التفعيل...' : 'فعّل حسابي'}
          </button>
        </form>
      </div>
    </div>
  );
}
