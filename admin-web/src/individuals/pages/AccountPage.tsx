import { useCallback, useEffect, useState } from 'react';
import { BookOpen, LogOut, ReceiptText, ShieldCheck, UserRound } from 'lucide-react';
import {
  Button, ErrorBanner, Tabs, TabsContent, TabsList, TabsTrigger,
} from '../../components/ui';
import { getCustomerSession, saveCustomerSession, storeApi, type Account } from '../api';
import { navigate } from '../IndividualsApp';
import { useCustomerSession } from '../useCustomerSession';
import { LearnersPanel } from './AccountLearners';
import { ProfilePanel } from './AccountProfile';
import { SecurityPanel } from './AccountSecurity';
import { OrdersPanel } from './OrdersPanel';

const tabs = [
  { value: 'profile', label: 'بياناتي', icon: UserRound },
  { value: 'learners', label: 'الطلاب ودوراتهم', icon: BookOpen },
  { value: 'orders', label: 'طلباتي', icon: ReceiptText },
  { value: 'security', label: 'الأمان', icon: ShieldCheck },
] as const;

export type AccountTab = (typeof tabs)[number]['value'];

export function isAccountTab(value: string | null): value is AccountTab {
  return tabs.some((tab) => tab.value === value);
}

export function AccountPage({ tab }: { tab: AccountTab }) {
  const session = useCustomerSession();
  const signedIn = Boolean(session);
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const fresh = await storeApi<Account>('/storefront/me/account');
      setAccount(fresh);
      setError(null);
      // Keep the header and stored session in step with what the server holds.
      const current = getCustomerSession();
      if (current && (current.customer.name !== fresh.customer.name || current.customer.email !== fresh.customer.email)) {
        saveCustomerSession({
          ...current,
          customer: { ...current.customer, name: fresh.customer.name, email: fresh.customer.email },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الحساب.');
    }
  }, []);

  useEffect(() => {
    if (!signedIn) navigate('/individuals/login');
    else void load();
  }, [signedIn, load]);

  if (!session) return null;

  const signOut = async () => {
    const { refreshToken } = session;
    navigate('/individuals');
    saveCustomerSession(null);
    // The local session is already gone; a failed call only leaves the server token to expire.
    await storeApi('/storefront/auth/logout', { method: 'POST', body: { refreshToken }, auth: false }).catch(() => undefined);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-indigo-950">حسابي</h1>
          <p className="text-sm text-slate-500"><bdi>{account?.customer.email ?? session.customer.email}</bdi></p>
        </div>
        <Button variant="outline" onClick={() => void signOut()}>
          <LogOut aria-hidden />
          تسجيل الخروج
        </Button>
      </div>

      <ErrorBanner error={error} onRetry={() => void load()} />

      <Tabs
        value={tab}
        onValueChange={(value) => navigate(value === 'orders' ? '/individuals/orders' : `/individuals/account?tab=${value}`)}
      >
        <TabsList>
          {tabs.map(({ value, label, icon: Icon }) => (
            <TabsTrigger key={value} value={value}>
              <Icon className="size-4" aria-hidden />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {!account && !error ? <div className="h-40 animate-pulse rounded-2xl bg-white shadow-sm" /> : null}
        {account ? (
          <>
            <TabsContent value="profile"><ProfilePanel account={account} onSaved={load} /></TabsContent>
            <TabsContent value="learners"><LearnersPanel learners={account.learners} onSaved={load} /></TabsContent>
            <TabsContent value="orders"><OrdersPanel /></TabsContent>
            <TabsContent value="security"><SecurityPanel account={account} onSaved={load} /></TabsContent>
          </>
        ) : null}
      </Tabs>
    </div>
  );
}
