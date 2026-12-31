import { useState, type FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button, Card, ErrorBanner, SuccessBanner, errorText } from '../../components/ui';
import { storeApi, type Account } from '../api';
import { AuthField } from './AuthField';

export function SecurityPanel({ account, onSaved }: { account: Account; onSaved: () => Promise<void> }) {
  return (
    <div className="space-y-4">
      <PasswordForm />
      <DeletionCard requestedAt={account.deletionRequestedAt} onSaved={onSaved} />
    </div>
  );
}

function PasswordForm() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = confirmPassword !== '' && newPassword !== confirmPassword;
  const valid = currentPassword !== '' && newPassword.length >= 8 && newPassword === confirmPassword;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await storeApi('/storefront/me/password', { method: 'POST', body: { currentPassword, newPassword } });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('تم تغيير كلمة المرور وتسجيل الخروج من الأجهزة الأخرى.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="تغيير كلمة المرور" subtitle="يبقى هذا الجهاز مسجلاً، وتنتهي الجلسات الأخرى بما فيها جلسات الطلاب.">
      <form className="max-w-md space-y-4" onSubmit={(event) => void submit(event)}>
        <AuthField label="كلمة المرور الحالية" icon={LockKeyhole} type="password" dir="ltr" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} disabled={busy} />
        <AuthField label="كلمة المرور الجديدة" icon={LockKeyhole} type="password" dir="ltr" autoComplete="new-password" hint="8 أحرف على الأقل" maxLength={72} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} disabled={busy} />
        <AuthField label="تأكيد كلمة المرور الجديدة" icon={LockKeyhole} type="password" dir="ltr" autoComplete="new-password" maxLength={72} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} disabled={busy} />
        {mismatch ? <p className="text-sm text-red-600">كلمتا المرور غير متطابقتين.</p> : null}
        <ErrorBanner error={error} />
        <SuccessBanner message={notice} />
        <Button type="submit" disabled={busy || !valid}>{busy ? 'جارٍ التغيير...' : 'تغيير كلمة المرور'}</Button>
      </form>
    </Card>
  );
}

function DeletionCard({ requestedAt, onSaved }: { requestedAt: string | null; onSaved: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const change = async (method: 'POST' | 'DELETE') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await storeApi('/storefront/me/deletion-request', { method });
      await onSaved();
      setConfirming(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="حذف الحساب" subtitle="تُحذف بياناتك الشخصية بعد 90 يوماً من الطلب. تبقى الفواتير، وتنتهي صلاحية الوصول إلى الدورات.">
      <div className="space-y-3">
        {requestedAt ? (
          <>
            <SuccessBanner message={`استلمنا طلب حذف حسابك بتاريخ ${new Date(requestedAt).toLocaleDateString()}. يُنفذ الحذف في ${new Date(new Date(requestedAt).getTime() + 90 * 86_400_000).toLocaleDateString()}.`} />
            <Button variant="outline" disabled={busy} onClick={() => void change('DELETE')}>إلغاء الطلب</Button>
          </>
        ) : (
          <Button variant="destructive" onClick={() => setConfirming(true)}>طلب حذف الحساب</Button>
        )}
        {!confirming ? <ErrorBanner error={error} /> : null}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="طلب حذف الحساب؟"
        description="بعد 90 يوماً تُحذف بياناتك وبيانات أبنائك نهائياً ولا يمكن استعادتها. يمكنك إلغاء الطلب من هذه الصفحة قبل ذلك."
        confirmLabel="إرسال الطلب"
        busy={busy}
        error={error}
        onConfirm={() => change('POST')}
      />
    </Card>
  );
}
