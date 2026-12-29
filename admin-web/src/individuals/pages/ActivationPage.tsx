import { useEffect, useState, type FormEvent } from 'react';
import { CircleCheck, CircleX, GraduationCap, KeyRound, LoaderCircle, LockKeyhole, UserRound } from 'lucide-react';
import { storeApi } from '../api';
import { navigate } from '../IndividualsApp';
import { AuthCard } from './AuthCard';
import { AuthField, authSubmitClass } from './AuthField';
import { isValidPhone, parsePhone, PhoneField } from './PhoneField';

type Learner = { id: string; name: string; grade: string };
type Details = {
  name: string;
  email: string;
  phone: string | null;
  learners: Array<{ id: string; name: string; grade: string | null }>;
};

const INVALID_LINK = 'رابط التفعيل غير صالح أو منتهي.';

/** Team-created accounts (including CSV imports) confirm their details here and choose a password. */
export function ActivationPage({ token }: { token: string }) {
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState(() => parsePhone(null));
  const [learners, setLearners] = useState<Learner[]>([]);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loadError, setLoadError] = useState<string | null>(token ? null : INVALID_LINK);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    storeApi<Details>('/storefront/onboarding/activation-details', { method: 'POST', body: { token }, auth: false })
      .then((details) => {
        if (!active) return;
        setEmail(details.email);
        setName(details.name);
        setPhone(parsePhone(details.phone));
        setLearners(details.learners.map((learner) => ({ ...learner, grade: learner.grade ?? '' })));
      })
      .catch((err) => { if (active) setLoadError(err instanceof Error ? err.message : INVALID_LINK); });
    return () => { active = false; };
  }, [token]);

  const complete = name.trim().length >= 2 && isValidPhone(phone) &&
    learners.every((learner) => learner.name.trim() && learner.grade.trim()) &&
    newPassword.length >= 8 && newPassword === confirmPassword;

  const updateLearner = (id: string, patch: Partial<Learner>) =>
    setLearners((current) => current.map((learner) => learner.id === id ? { ...learner, ...patch } : learner));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !complete) return;
    setBusy(true);
    setError(null);
    try {
      await storeApi<void>('/storefront/onboarding/activate', {
        method: 'POST',
        body: { token, newPassword, name: name.trim(), phone: `${phone.number}`, learners },
        auth: false,
      });
      setDone(true);
      setTimeout(() => navigate('/individuals/login'), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : INVALID_LINK);
    } finally {
      setBusy(false);
    }
  };

  if (done) return <AuthCard icon={CircleCheck} title="تم تفعيل حسابك بنجاح!" description="جارٍ تحويلك لصفحة الدخول..." />;
  if (loadError) return <AuthCard icon={CircleX} title="تعذّر تفعيل الحساب" description={loadError} />;
  if (email === null) return <AuthCard icon={LoaderCircle} title="جارٍ التحقق من الرابط..." />;

  return (
    <AuthCard icon={KeyRound} title="أكمل بيانات حسابك" description="أنشأ فريق منصة ألف حسابك. أكمل البيانات واختر كلمة مرور لتفعيله.">
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <p className="rounded-xl bg-indigo-50 px-3 py-2 text-center text-sm text-indigo-900"><bdi>{email}</bdi></p>
        <AuthField label="الاسم الكامل" icon={UserRound} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} maxLength={100} required />
        <PhoneField value={phone} onChange={setPhone} disabled={busy} />
        {learners.map((learner, index) => (
          <fieldset key={learner.id} className="space-y-3 rounded-2xl border border-indigo-100 p-3">
            <legend className="px-1 text-sm font-bold text-indigo-950">الطالب {index + 1}</legend>
            <AuthField label="اسم الطالب" icon={UserRound} value={learner.name} onChange={(e) => updateLearner(learner.id, { name: e.target.value })} disabled={busy} maxLength={100} required />
            <AuthField label="الصف الدراسي" icon={GraduationCap} value={learner.grade} onChange={(e) => updateLearner(learner.id, { grade: e.target.value })} disabled={busy} maxLength={50} required />
          </fieldset>
        ))}
        <AuthField label="كلمة المرور" icon={LockKeyhole} type="password" dir="ltr" autoComplete="new-password" hint="8 أحرف على الأقل" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} disabled={busy} />
        <AuthField label="تأكيد كلمة المرور" icon={LockKeyhole} type="password" dir="ltr" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} disabled={busy} />
        {confirmPassword && newPassword !== confirmPassword ? <p className="text-sm text-red-600">كلمتا المرور غير متطابقتين.</p> : null}
        {error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p> : null}
        <button type="submit" disabled={busy || !complete} className={authSubmitClass}>
          {busy ? 'جارٍ التفعيل...' : 'فعّل حسابي'}
        </button>
      </form>
    </AuthCard>
  );
}
