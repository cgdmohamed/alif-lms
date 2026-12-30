import { UserRound } from 'lucide-react';
import alifLogo from '../../../mobile/assets/images/alif-logo.png';
import { useCustomerSession } from '../individuals/useCustomerSession';
import { PublicLink } from './PublicLink';
import { usePathname } from './usePathname';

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
export function MarketingHeader({ path = '/' }: { path?: string }) {
  const session = useCustomerSession();
  // Track client-side navigation too: `/individuals/*` all map to one PublicApp route.
  const currentPath = usePathname(path);
  return (
    <header className="sticky top-0 z-40 border-b border-[#c7d2fe] bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex min-h-16 w-full max-w-[90rem] flex-wrap items-center justify-between gap-2 px-4 py-3">
        <PublicLink href="/" className="flex items-center gap-3" aria-label="الصفحة الرئيسية لألف المستقبل">
          <img src={alifLogo} alt="شعار ألف المستقبل" width="36" height="36" className="h-9 w-9 rounded-lg object-contain" />
          <span className="text-lg font-bold text-[#312e81]">ألف المستقبل</span>
        </PublicLink>
        <nav aria-label="التنقل الرئيسي" className="order-3 flex w-full flex-wrap items-center justify-center gap-1 text-sm font-medium lg:order-none lg:w-auto">
          {links.map((link) => {
            const active = isActive(currentPath, link.href);
            return (
              <PublicLink
                key={link.href}
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={`rounded-lg px-3 py-2 transition-colors ${
                  active ? 'bg-[#eef2ff] text-[#4f46e5]' : 'text-[#312e81] hover:bg-[#eef2ff]'
                }`}
              >
                {link.label}
              </PublicLink>
            );
          })}
          {session ? (
            <PublicLink
              href="/individuals/orders"
              rel="nofollow"
              aria-current={currentPath === '/individuals/orders' ? 'page' : undefined}
              className={`rounded-lg px-3 py-2 transition-colors ${
                currentPath === '/individuals/orders'
                  ? 'bg-[#eef2ff] text-[#4f46e5]'
                  : 'text-[#312e81] hover:bg-[#eef2ff]'
              }`}
            >
              طلباتي
            </PublicLink>
          ) : null}
        </nav>
        <div className="flex items-center gap-2 text-sm font-medium">
          {session ? (
            <PublicLink
              href="/individuals/account"
              rel="nofollow"
              aria-current={currentPath === '/individuals/account' ? 'page' : undefined}
              className="inline-flex items-center gap-2 rounded-full bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#312e81]"
            >
              <UserRound className="size-4 shrink-0" aria-hidden />
              {session.customer.name}
            </PublicLink>
          ) : (
            <PublicLink
              href="/individuals/login"
              rel="nofollow"
              className="inline-flex items-center gap-2 rounded-lg bg-[#4f46e5] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#312e81]"
            >
              <UserRound className="size-4 shrink-0" aria-hidden />
              دخول / حساب جديد
            </PublicLink>
          )}
        </div>
      </div>
    </header>
  );
}
