import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { Button, ErrorBanner, Field, Input, errorText } from '../components/ui';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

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
    <div className="grid min-h-screen place-items-center bg-linear-to-br from-primary to-primary/70 p-4">
      <Card className="w-full max-w-sm shadow-xl">
        <CardHeader className="text-center">
          <span className="mx-auto mb-2 grid size-10 place-items-center rounded-lg bg-primary text-lg font-bold text-primary-foreground">
            أ
          </span>
          <CardTitle>منصة ألف</CardTitle>
          <CardDescription>لوحة إدارة المدارس والمكتبة والفوترة</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(event) => void submit(event)}>
            <Field label="البريد الإلكتروني">
              <Input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="owner@alif.local"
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

            <ErrorBanner error={error} />
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'جارٍ الدخول...' : 'دخول'}
            </Button>
            <p className="mt-3 text-center text-xs text-muted-foreground">
              الوصول مقتصر على مدير المنصة وأدمن المدرسة.
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
