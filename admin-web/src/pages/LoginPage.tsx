import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { errorText, Field } from '../components/ui';

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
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
    <div className="login-page">
      <form className="login-card" onSubmit={(event) => void submit(event)}>
        <div className="login-brand">
          <span className="brand-mark">أ</span>
          <h1>منصة ألف</h1>
          <p>لوحة إدارة المدارس والمكتبة والفوترة</p>
        </div>

        <Field label="البريد الإلكتروني">
          <input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="owner@alif.local"
          />
        </Field>
        <Field label="كلمة المرور">
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>

        {error && <div className="banner error">{error}</div>}
        <button type="submit" className="button primary full" disabled={busy}>
          {busy ? 'جارٍ الدخول...' : 'دخول'}
        </button>
        <p className="muted tiny">الوصول مقتصر على مدير المنصة وأدمن المدرسة.</p>
      </form>
    </div>
  );
}
