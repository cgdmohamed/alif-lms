import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

/**
 * Code-split entry: the browser fetches only the chunk matching the path.
 * /individuals/* loads the public storefront; everything else loads the
 * staff dashboard. Shared framework code stays in the vendor chunk.
 */
const isIndividuals = window.location.pathname.startsWith('/individuals');

const Root = isIndividuals
  ? lazy(() => import('./individuals/IndividualsApp'))
  : lazy(() => import('./AdminRoot'));

createRoot(root).render(
  <StrictMode>
    <Suspense fallback={<div className="min-h-screen bg-[#eef2ff]" dir="rtl" />}>
      <Root />
    </Suspense>
  </StrictMode>,
);
