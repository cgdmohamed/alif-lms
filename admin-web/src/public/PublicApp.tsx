import { useCallback, useEffect, useState, type ReactNode } from 'react';
import IndividualsApp from '../individuals/IndividualsApp';
import { AboutPage } from './AboutPage';
import defaultMarketingConfig from './defaultMarketingConfig.json';
import { ContactPage } from './ContactPage';
import { FaqPage } from './FaqPage';
import { IndividualsInfoPage } from './IndividualsInfoPage';
import { LegalPage } from './LegalPage';
import { MarketingFooter } from './MarketingFooter';
import { MarketingHeader } from './MarketingHeader';
import { MarketingHomePage } from './MarketingHomePage';
import { SchoolsInfoPage } from './SchoolsInfoPage';
import { loadMarketingConfig, type MarketingConfig } from './marketing';
import { PublicLink } from './PublicLink';
import { isCourseDetailPath } from './courseUrl';
import { PublicPageMeta } from './seo';
import { ScrollToTopButton } from './ScrollToTopButton';
import { usePathname } from './usePathname';
import { pageMeta } from './pageMeta';
import { parsePublicRoute, ROUTE_PATHS, type PublicRoute } from './route';

export { parsePublicRoute };

/** Shared layout wrapper, reused by the build-time prerenderer. */
export function MarketingLayout({
  route,
  config,
  children,
  notice,
  onRetry,
}: {
  route: PublicRoute;
  config: MarketingConfig;
  children: ReactNode;
  notice?: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div dir="rtl" className="flex min-h-screen flex-col bg-[#eef2ff] text-[#1e1b4b]">
      <MarketingHeader path={ROUTE_PATHS[route]} />
      <main
        className={route === 'home'
          ? 'w-full flex-1 pb-16'
          : `mx-auto w-full max-w-[90rem] flex-1 px-4 pb-16 ${route === 'storefront' ? 'pt-8' : ''}`}
      >
        {notice ? (
          <div className="mx-auto my-4 flex max-w-3xl flex-wrap items-center justify-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-900">
            <span>تعذّر تحديث محتوى الصفحات العامة. يُعرض المحتوى الافتراضي.</span>
            {onRetry ? (
              <button type="button" onClick={onRetry} className="rounded-lg bg-[#4f46e5] px-4 py-1.5 text-xs font-bold text-white">
                إعادة المحاولة
              </button>
            ) : null}
          </div>
        ) : null}
        {children}
      </main>
      <MarketingFooter links={config.footer} appDownload={config.appDownload} />
      <ScrollToTopButton />
    </div>
  );
}

/** Renders the page body for a route; the static prerenderer uses the same function. */
export function MarketingPage({ route, config }: { route: PublicRoute; config: MarketingConfig }) {
  const pathname = usePathname(ROUTE_PATHS[route]);
  switch (route) {
    case 'storefront':
      return (
        <>
          {/* Course detail pages own their indexable head tags (title, canonical, JSON-LD). */}
          {isCourseDetailPath(pathname) ? null : (
            <PublicPageMeta {...pageMeta('storefront', config)} path={pathname} />
          )}
          <IndividualsApp />
        </>
      );
    case 'for-individuals': return <IndividualsInfoPage config={config} />;
    case 'for-schools': return <SchoolsInfoPage config={config} />;
    case 'terms':
    case 'privacy':
    case 'refund-policy':
    case 'registration-policy':
    case 'recording-policy':
    case 'digital-conduct':
      return <LegalPage kind={route} config={config} />;
    case 'about': return <AboutPage config={config} />;
    case 'faq': return <FaqPage config={config} />;
    case 'contact': return <ContactPage config={config} />;
    case 'not-found':
      return (
        <div className="mx-auto my-12 max-w-xl rounded-2xl border border-[#c7d2fe] bg-white p-10 text-center shadow-sm">
          <PublicPageMeta {...pageMeta('not-found', config)} />
          <h1 className="text-3xl font-bold text-[#1e1b4b]">الصفحة غير موجودة</h1>
          <p className="mt-4 leading-8 text-[#475569]">لم نعثر على الصفحة التي تبحث عنها. يمكنك العودة إلى الصفحة الرئيسية أو تصفّح البرامج التدريبية.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <PublicLink href="/" className="rounded-xl bg-[#4f46e5] px-6 py-3 text-sm font-bold text-white hover:bg-[#312e81]">الصفحة الرئيسية</PublicLink>
            <PublicLink href="/individuals" className="rounded-xl border border-[#c7d2fe] px-6 py-3 text-sm font-bold text-[#312e81] hover:bg-[#eef2ff]">الدورات التدريبية</PublicLink>
          </div>
        </div>
      );
    default: return <MarketingHomePage config={config} />;
  }
}

export default function PublicApp() {
  const [route, setRoute] = useState<PublicRoute>(() => parsePublicRoute(window.location.pathname));
  const [config, setConfig] = useState<MarketingConfig>(defaultMarketingConfig as MarketingConfig);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handler = () => setRoute(parsePublicRoute(window.location.pathname));
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);

  // SPA navigation between public pages starts at the top of the new page.
  useEffect(() => { window.scrollTo(0, 0); }, [route]);

  const load = useCallback(async () => {
    setError(null);
    try {
      setConfig(await loadMarketingConfig());
    } catch {
      setError('تعذّر تحميل محتوى الصفحات العامة. يرجى المحاولة مرة أخرى.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <MarketingLayout
      route={route}
      config={config}
      notice={error}
      onRetry={error ? () => void load() : undefined}
    >
      <MarketingPage route={route} config={config} />
    </MarketingLayout>
  );
}
