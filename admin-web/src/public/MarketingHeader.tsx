import { getCustomerSession } from '../individuals/api';
import { navigate } from '../individuals/IndividualsApp';

const links = [
  { label: 'الرئيسية', href: '/' },
  { label: 'للأفراد', href: '/for-individuals' },
  { label: 'للمدارس', href: '/for-schools' },
  { label: 'الدورات', href: '/individuals' },
];

export function MarketingHeader() {
  const path = window.location.pathname;
  const session = getCustomerSession();
  return (
    <header className="sticky top-0 z-40 border-b border-[#c7d2fe] bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4">
        <button type="button" onClick={() => navigate('/')} className="flex items-center gap-3">
          <img src="/alif-logo.png" alt="ألف" className="h-9 w-9 rounded-lg" />
          <span className="text-lg font-bold text-[#312e81]">ألف للتعلّم</span>
        </button>
        <nav className="flex flex-wrap items-center gap-1 text-sm font-medium">
          {links.map((link) => (
            <button
              key={link.href}
              type="button"
              onClick={() => navigate(link.href)}
              className={`rounded-lg px-3 py-2 transition-colors ${
                path === link.href
                  ? 'bg-[#eef2ff] text-[#4f46e5]'
                  : 'text-[#312e81] hover:bg-[#eef2ff]'
              }`}
            >
              {link.label}
            </button>
          ))}
        </nav>
        <div className="flex items-center gap-2 text-sm font-medium">
          <button
            type="button"
            onClick={() => { window.location.href = '/admin'; }}
            className="rounded-lg px-3 py-2 text-[#312e81] transition-colors hover:bg-[#eef2ff]"
          >
            لوحة الإدارة
          </button>
          {session ? (
            <button
              type="button"
              onClick={() => navigate('/individuals/orders')}
              className="rounded-lg bg-[#4f46e5] px-4 py-2 text-white transition-colors hover:bg-[#312e81]"
            >
              طلباتي
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/individuals/signup')}
              className="rounded-lg bg-[#4f46e5] px-4 py-2 text-white transition-colors hover:bg-[#312e81]"
            >
              ابدأ الآن
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
