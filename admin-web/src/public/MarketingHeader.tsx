import alifLogo from '../../../mobile/assets/images/alif-logo.png';
import { getCustomerSession } from '../individuals/api';
import { navigate } from '../individuals/IndividualsApp';

const links = [
  { label: 'الرئيسية', href: '/' },
  { label: 'للأفراد', href: '/for-individuals' },
  { label: 'للمدارس', href: '/for-schools' },
  { label: 'الدورات', href: '/individuals' },
  { label: 'من نحن', href: '/about' },
  { label: 'تواصل معنا', href: '/contact' },
];

function isActive(path: string, href: string): boolean {
  if (href === '/individuals') return path === '/individuals' || path.startsWith('/individuals/');
  return path === href;
}

/** Single shared navigation for every public page, including `/individuals/*`. */
export function MarketingHeader() {
  const path = window.location.pathname;
  const session = getCustomerSession();
  return (
    <header className="sticky top-0 z-40 border-b border-[#c7d2fe] bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex min-h-16 w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
        <button type="button" onClick={() => navigate('/')} className="flex items-center gap-3">
          <img src={alifLogo} alt="ألف" className="h-9 w-9 rounded-lg object-contain" />
          <span className="text-lg font-bold text-[#312e81]">ألف المستقبل</span>
        </button>
        <nav aria-label="التنقل الرئيسي" className="order-3 flex w-full flex-wrap items-center justify-center gap-1 text-sm font-medium lg:order-none lg:w-auto">
          {links.map((link) => {
            const active = isActive(path, link.href);
            return (
              <button
                key={link.href}
                type="button"
                onClick={() => navigate(link.href)}
                className={`rounded-lg px-3 py-2 transition-colors ${
                  active ? 'bg-[#eef2ff] text-[#4f46e5]' : 'text-[#312e81] hover:bg-[#eef2ff]'
                }`}
              >
                {link.label}
              </button>
            );
          })}
          {session ? (
            <button
              type="button"
              onClick={() => navigate('/individuals/orders')}
              className={`rounded-lg px-3 py-2 transition-colors ${
                path === '/individuals/orders'
                  ? 'bg-[#eef2ff] text-[#4f46e5]'
                  : 'text-[#312e81] hover:bg-[#eef2ff]'
              }`}
            >
              طلباتي
            </button>
          ) : null}
        </nav>
        <div className="flex items-center gap-2 text-sm font-medium">
          {session ? (
            <span className="rounded-full bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white">
              {session.customer.name}
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('/individuals/login')}
                className="rounded-lg px-3 py-2 text-[#312e81] transition-colors hover:bg-[#eef2ff]"
              >
                تسجيل الدخول
              </button>
              <button
                type="button"
                onClick={() => navigate('/individuals/signup')}
                className="rounded-lg bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#312e81]"
              >
                إنشاء حساب
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
