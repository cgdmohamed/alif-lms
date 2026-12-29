import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

/**
 * Code-split entry: the browser fetches only the chunk matching the path.
 * Everything except `/admin*` is the public marketing/storefront app; `/admin`
 * loads the staff dashboard. Shared framework code stays in the vendor chunk.
 */
const path = window.location.pathname;
const isAdminPath = path === '/admin' || path.startsWith('/admin/');

if (isAdminPath) {
  document.title = 'لوحة منصة ألف';
  document.querySelector('meta[name="robots"]')?.setAttribute('content', 'noindex, nofollow');
}

const Root = isAdminPath
  ? lazy(() => import('./AdminRoot'))
  : lazy(() => import('./public/PublicApp'));

createRoot(root).render(
  <StrictMode>
    <Suspense fallback={<div className="min-h-screen bg-[#eef2ff]" dir="rtl" />}>
      <Root />
    </Suspense>
  </StrictMode>,
);
