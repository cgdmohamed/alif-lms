import { useState } from 'react';
import { CircleCheck, MailCheck } from 'lucide-react';
import { getCustomerSession, saveCustomerSession, storeApi } from '../api';
import { navigate } from '../IndividualsApp';
import { AuthCard } from './AuthCard';
import { authSubmitClass } from './AuthField';

/** Confirms on a click, so mail scanners that open links cannot complete the change. */
export function ConfirmEmailPage({ token }: { token: string }) {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(token ? null : 'رابط تأكيد البريد غير صالح أو منتهي');
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await storeApi<{ email: string; customerId: string }>('/storefront/auth/confirm-email-change', {
        method: 'POST', body: { token }, auth: false,
      });
      const session = getCustomerSession();
      if (session?.customer.id === result.customerId) {
        saveCustomerSession({ ...session, customer: { ...session.customer, email: result.email } });
      }
      setDone(result.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تأكيد البريد.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <AuthCard icon={CircleCheck} title="تم تغيير بريدك" description={`استخدم ${done} لتسجيل الدخول من الآن.`}>
        <button type="button" className={authSubmitClass} onClick={() => navigate('/individuals/account')}>الذهاب إلى حسابي</button>
      </AuthCard>
    );
  }

  return (
    <AuthCard icon={MailCheck} title="تأكيد البريد الجديد" description="اضغط الزر لاستخدام هذا البريد لحسابك.">
      {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
      <button type="button" className={authSubmitClass} disabled={busy || !token} onClick={() => void confirm()}>
        {busy ? 'جارٍ التأكيد...' : 'تأكيد البريد'}
      </button>
    </AuthCard>
  );
}
