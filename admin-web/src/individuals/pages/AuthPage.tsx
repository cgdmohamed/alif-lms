import type { KeyboardEvent } from 'react';
import { LogIn, UserPlus } from 'lucide-react';
import { navigate } from '../IndividualsApp';
import { LoginForm } from './LoginPage';
import { SignupForm } from './SignupPage';

const tabs = [
  { mode: 'login', label: 'تسجيل الدخول', icon: LogIn },
  { mode: 'signup', label: 'إنشاء حساب', icon: UserPlus },
] as const;

type Mode = (typeof tabs)[number]['mode'];

/** Sign in and sign up share one card; each tab keeps its own URL so existing links still work. */
export function AuthPage({ mode, onAuth }: { mode: Mode; onAuth: () => void }) {
  // Keep `?next=` so checkout can resume after switching tabs.
  const open = (next: Mode) => navigate(`/individuals/${next}${window.location.search}`);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = mode === 'login' ? 'signup' : 'login';
    open(next);
    document.getElementById(`auth-tab-${next}`)?.focus();
  };

  return (
    <div className="mx-auto my-4 max-w-md rounded-3xl border border-indigo-100 bg-white shadow-lg sm:my-8">
      <div className="min-w-0 p-5 sm:p-8">
        <h1 className="text-2xl font-extrabold text-indigo-950">{mode === 'login' ? 'أهلاً بعودتك' : 'أنشئ حسابك'}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {mode === 'login' ? 'سجّل الدخول لمتابعة طلباتك ودوراتك.' : 'سجّل لحسابك لشراء الدورات وإدارة ملفات أبنائك.'}
        </p>
        <div role="tablist" aria-label="الدخول أو إنشاء حساب" className="my-6 grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1">
          {tabs.map(({ mode: tab, label, icon: Icon }) => (
            <button
              key={tab}
              id={`auth-tab-${tab}`}
              type="button"
              role="tab"
              aria-selected={mode === tab}
              aria-controls={`auth-panel-${tab}`}
              tabIndex={mode === tab ? 0 : -1}
              onClick={() => { if (mode !== tab) open(tab); }}
              onKeyDown={onKeyDown}
              className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                mode === tab ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-indigo-950'
              }`}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        {/* Both panels stay mounted so switching tabs does not clear what was typed. */}
        <div id="auth-panel-login" role="tabpanel" aria-labelledby="auth-tab-login" hidden={mode !== 'login'}>
          <LoginForm onAuth={onAuth} />
        </div>
        <div id="auth-panel-signup" role="tabpanel" aria-labelledby="auth-tab-signup" hidden={mode !== 'signup'}>
          <SignupForm onAuth={onAuth} />
        </div>
      </div>
    </div>
  );
}
