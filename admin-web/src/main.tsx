import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

/**
 * Code-split entry: the browser fetches only the chunk matching the path.
 * `/`, `/for-individuals`, `/for-schools` and `/individuals/*` load the public
 * marketing and storefront app; `/admin` (and any other staff path) loads the
 * admin dashboard. Shared framework code stays in the vendor chunk.
 */
const path = window.location.pathname;
const PUBLIC_ROOTS = ['/', '/for-individuals', '/for-schools', '/individuals', '/terms', '/privacy', '/about', '/faq', '/contact'];
const isPublic = PUBLIC_ROOTS.some((prefix) =>
  prefix === '/' ? path === '/' : path === prefix || path.startsWith(`${prefix}/`),
);

const Root = isPublic
  ? lazy(() => import('./public/PublicApp'))
  : lazy(() => import('./AdminRoot'));

createRoot(root).render(
  <StrictMode>
    <Suspense fallback={<div className="min-h-screen bg-[#eef2ff]" dir="rtl" />}>
      <Root />
    </Suspense>
  </StrictMode>,
);
