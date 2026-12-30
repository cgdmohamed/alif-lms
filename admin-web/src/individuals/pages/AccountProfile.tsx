import { useState, type FormEvent } from 'react';
import { LockKeyhole, Mail, UserRound } from 'lucide-react';
import { Button, Card, ErrorBanner, SuccessBanner, errorText } from '../../components/ui';
import { storeApi, type Account } from '../api';
import { AuthField } from './AuthField';
import { isValidPhone, parsePhone, PhoneField } from './PhoneField';

export function ProfilePanel({ account, onSaved }: { account: Account; onSaved: () => Promise<void> }) {
  return (
    <div className="space-y-4">
      <DetailsForm account={account} onSaved={onSaved} />
      <EmailForm account={account} onSaved={onSaved} />
    </div>
  );
}

function DetailsForm({ account, onSaved }: { account: Account; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(account.customer.name);
  const [phone, setPhone] = useState(() => parsePhone(account.customer.phone));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // An older number in another format is left alone unless the customer edits it.
  const initial = parsePhone(account.customer.phone);
  const phoneChanged = phone.number !== '' && (phone.number !== initial.number || phone.dial !== initial.dial);
  const nameChanged = name.trim() !== account.customer.name;
  const canSave = (nameChanged || phoneChanged) && name.trim().length >= 2 && (!phoneChanged || isValidPhone(phone));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !canSave) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await storeApi('/storefront/me', {
        method: 'PATCH',
        body: {
          ...(nameChanged ? { name: name.trim() } : {}),
          ...(phoneChanged ? { phone: `${phone.dial}${phone.number}` } : {}),
        },
      });
      await onSaved();
      setNotice('تم حفظ بياناتك.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="البيانات الشخصية">
      <form className="max-w-md space-y-4" onSubmit={(event) => void submit(event)}>
        <AuthField label="الاسم الكامل" icon={UserRound} autoComplete="name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
        <PhoneField value={phone} onChange={setPhone} disabled={busy} required={false} />
        <ErrorBanner error={error} />
        <SuccessBanner message={notice} />
        <Button type="submit" disabled={busy || !canSave}>{busy ? 'جارٍ الحفظ...' : 'حفظ التغييرات'}</Button>
      </form>
    </Card>
  );
}

function EmailForm({ account, onSaved }: { account: Account; onSaved: () => Promise<void> }) {
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !newEmail.trim() || !password) return;
    setBusy(true);
    setError(null);
    try {
      await storeApi('/storefront/me/email-change', {
        method: 'POST',
        body: { newEmail: newEmail.trim().toLowerCase(), password },
      });
      setNewEmail('');
      setPassword('');
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="البريد الإلكتروني" subtitle="لن يتغير بريدك قبل الضغط على رابط التأكيد المرسل إلى العنوان الجديد.">
      <form className="max-w-md space-y-4" onSubmit={(event) => void submit(event)}>
        {account.pendingEmail ? (
          <SuccessBanner message={`أرسلنا رابط التأكيد إلى ${account.pendingEmail}. الرابط صالح لمدة 24 ساعة.`} />
        ) : null}
        <AuthField label="البريد الجديد" icon={Mail} type="email" dir="ltr" autoComplete="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} disabled={busy} />
        <AuthField label="كلمة المرور الحالية" icon={LockKeyhole} type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
        <ErrorBanner error={error} />
        <Button type="submit" disabled={busy || !newEmail.trim() || !password}>{busy ? 'جارٍ الإرسال...' : 'أرسل رابط التأكيد'}</Button>
      </form>
    </Card>
  );
}
