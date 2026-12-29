import { useCallback, useEffect, useState } from 'react';
import IndividualsApp from '../individuals/IndividualsApp';
import { AboutPage } from './AboutPage';
import { ContactPage } from './ContactPage';
import { FaqPage } from './FaqPage';
import { IndividualsInfoPage } from './IndividualsInfoPage';
import { LegalPage } from './LegalPage';
import { MarketingFooter } from './MarketingFooter';
import { MarketingHeader } from './MarketingHeader';
import { MarketingHomePage } from './MarketingHomePage';
import { SchoolsInfoPage } from './SchoolsInfoPage';
import { loadMarketingConfig, type MarketingConfig } from './marketing';

type PublicRoute = 'home' | 'for-individuals' | 'for-schools' | 'storefront' | 'terms' | 'privacy' | 'registration-policy' | 'recording-policy' | 'digital-conduct' | 'about' | 'faq' | 'contact';

function parsePublicRoute(): PublicRoute {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path === '/for-individuals') return 'for-individuals';
  if (path === '/for-schools') return 'for-schools';
  if (path === '/terms') return 'terms';
  if (path === '/privacy') return 'privacy';
  if (path === '/registration-policy') return 'registration-policy';
  if (path === '/recording-policy') return 'recording-policy';
  if (path === '/digital-conduct') return 'digital-conduct';
  if (path === '/about') return 'about';
  if (path === '/faq') return 'faq';
  if (path === '/contact') return 'contact';
  if (path === '/individuals' || path.startsWith('/individuals/')) return 'storefront';
  return 'home';
}

export default function PublicApp() {
  const [route, setRoute] = useState<PublicRoute>(parsePublicRoute);
  const [config, setConfig] = useState<MarketingConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handler = () => setRoute(parsePublicRoute());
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

  const content = (() => {
    if (route === 'storefront') return <IndividualsApp />;
    if (error) {
      return (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-700">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-4 rounded-xl bg-[#4f46e5] px-5 py-2 text-sm font-bold text-white"
          >
            إعادة المحاولة
          </button>
        </div>
      );
    }
    if (!config) {
      return (
        <div className="space-y-6">
          <div className="h-64 animate-pulse rounded-3xl bg-white/70" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[1, 2, 3].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-white/70" />)}
          </div>
        </div>
      );
    }
    if (route === 'for-individuals') return <IndividualsInfoPage config={config} />;
    if (route === 'for-schools') return <SchoolsInfoPage config={config} />;
    if (route === 'terms' || route === 'privacy' || route === 'registration-policy' || route === 'recording-policy' || route === 'digital-conduct') return <LegalPage kind={route} config={config} />;
    if (route === 'about') return <AboutPage config={config} />;
    if (route === 'faq') return <FaqPage config={config} />;
    if (route === 'contact') return <ContactPage config={config} />;
    return <MarketingHomePage config={config} />;
  })();

  return (
    <div dir="rtl" className="flex min-h-screen flex-col bg-[#eef2ff] text-[#1e1b4b]">
      <MarketingHeader />
      <main
        className={route === 'home'
          ? 'w-full flex-1 pb-16'
          : `mx-auto w-full flex-1 px-4 pb-16 ${route === 'storefront' ? 'max-w-5xl pt-8' : 'max-w-6xl'}`}
      >
        {content}
      </main>
      <MarketingFooter links={config?.footer} />
    </div>
  );
}
