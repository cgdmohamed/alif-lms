import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { Button, ErrorBanner, Field, Input, errorText } from '../components/ui';
import { BrandArtwork } from '../components/BrandArtwork';
import alifLogo from '../../../mobile/assets/images/alif-logo.png';

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const forgotPassword = async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    if (!email.includes('@')) {
      setNotice('اكتب بريدك الإلكتروني أولاً.');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email: email.trim() }, auth: false });
      setNotice('إذا كان البريد لمعلم أو مدير مدرسة فستصلك رسالة لتعيين كلمة المرور.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="ambient-surface grid min-h-dvh lg:grid-cols-2">
      <section className="flex items-center justify-center px-5 py-12 sm:px-12">
        <div className="w-full max-w-md">
          <img src={alifLogo} alt="ألف المستقبل" className="mb-8 size-20 rounded-xl bg-white object-contain" />
          <p className="mb-2 text-sm font-medium text-primary">لوحة الإدارة</p>
          <h1>مرحباً بعودتك</h1>
          <p className="mb-8 mt-3 text-muted-foreground">سجّل الدخول إلى حسابك لإدارة منصة ألف.</p>
          <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)} aria-busy={busy}>
            <Field label="البريد الإلكتروني">
              <Input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                dir="ltr"
              />
            </Field>
            <Field label="كلمة المرور">
              <Input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>

            <Button type="button" variant="link" size="sm" className="self-start p-0" disabled={busy} onClick={() => void forgotPassword()}>
              نسيت كلمة المرور؟
            </Button>
            {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}

            <ErrorBanner error={error} />
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy ? 'جارٍ الدخول...' : 'دخول'}
            </Button>
            <p className="mt-3 text-center text-xs text-muted-foreground">
              تظهر لك الأدوات والبيانات المتاحة وفق صلاحيات حسابك.
            </p>
          </form>
        </div>
      </section>
      <aside className="brand-hero relative hidden overflow-hidden p-12 lg:flex lg:flex-col lg:justify-center xl:p-20">
        <BrandArtwork className="mb-10 w-full max-w-sm self-center" />
        <h2 className="text-3xl font-bold leading-relaxed">إدارة التعليم، بوضوح.</h2>
        <p className="mt-4 max-w-md text-lg leading-relaxed text-white/85">المدارس والمحتوى واللقاءات في مساحة واحدة، لتبقى أقرب إلى ما يحتاج اهتمامك.</p>
      </aside>
    </main>
  );
}
