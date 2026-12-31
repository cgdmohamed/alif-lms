import { useCallback, useEffect, useState } from 'react';

import { CatalogPage } from './pages/CatalogPage';
import { CourseDetailPage } from './pages/CourseDetailPage';
import { AuthPage } from './pages/AuthPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { ActivationPage } from './pages/ActivationPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { AccountPage, isAccountTab, type AccountTab } from './pages/AccountPage';
import { ConfirmEmailPage } from './pages/ConfirmEmailPage';
import { getCustomerSession } from './api';

/** Navigate within the SPA without a full page reload, starting at the top. */
export function navigate(path: string): void {
  history.pushState({}, '', path);
  window.scrollTo(0, 0);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

type Route =
  | { page: 'catalog' }
  | { page: 'course'; courseSlug: string }
  | { page: 'signup' }
  | { page: 'login' }
  | { page: 'verify-email'; token: string }
  | { page: 'activation'; token: string }
  | { page: 'forgot-password' }
  | { page: 'reset-password'; token: string }
  | { page: 'checkout'; courseId: string }
  | { page: 'account'; tab: AccountTab }
  | { page: 'confirm-email'; token: string };

function parseRoute(): Route {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  if (path === '/individuals' || path === '/individuals/') return { page: 'catalog' };
  if (path.startsWith('/individuals/courses/')) {
    const segment = path.split('/')[3] ?? '';
    try {
      return { page: 'course', courseSlug: decodeURIComponent(segment) };
    } catch {
      return { page: 'course', courseSlug: segment };
    }
  }
  if (path === '/individuals/signup') return { page: 'signup' };
  if (path === '/individuals/login') return { page: 'login' };
  if (path === '/individuals/verify-email') return { page: 'verify-email', token: params.get('token') ?? '' };
  if (path === '/individuals/activate') return { page: 'activation', token: params.get('token') ?? '' };
  if (path === '/individuals/forgot-password') return { page: 'forgot-password' };
  if (path === '/individuals/reset-password') return { page: 'reset-password', token: params.get('token') ?? '' };
  if (path.startsWith('/individuals/checkout/')) {
    return { page: 'checkout', courseId: path.split('/')[3] ?? '' };
  }
  if (path === '/individuals/orders') return { page: 'account', tab: 'orders' };
  if (path === '/individuals/account') {
    const tab = params.get('tab');
    return { page: 'account', tab: isAccountTab(tab) ? tab : 'profile' };
  }
  if (path === '/individuals/confirm-email') return { page: 'confirm-email', token: params.get('token') ?? '' };
  return { page: 'catalog' };
}

export default function IndividualsApp() {
  const [route, setRoute] = useState<Route>(() => parseRoute());
  const [authTick, setAuthTick] = useState(0);

  useEffect(() => {
    const handler = () => setRoute(parseRoute());
    window.addEventListener('popstate', handler);
    // A page's own effect runs before this one, so it may already have redirected.
    handler();
    return () => window.removeEventListener('popstate', handler);
  }, []);

  const refreshAuth = useCallback(() => setAuthTick((v) => v + 1), []);

  const page = (() => {
    switch (route.page) {
      case 'catalog': return <CatalogPage />;
      case 'course': return <CourseDetailPage courseSlug={route.courseSlug} />;
      case 'signup':
      case 'login': return <AuthPage mode={route.page} onAuth={refreshAuth} />;
      case 'verify-email': return <VerifyEmailPage token={route.token} />;
      case 'activation': return <ActivationPage token={route.token} />;
      case 'forgot-password': return <ForgotPasswordPage />;
      case 'reset-password': return <ResetPasswordPage token={route.token} />;
      case 'checkout': return <CheckoutPage courseId={route.courseId} onAuth={refreshAuth} />;
      case 'account': return <AccountPage tab={route.tab} />;
      case 'confirm-email': return <ConfirmEmailPage token={route.token} />;
      default: return <CatalogPage />;
    }
  })();

  return <div key={authTick}>{page}</div>;
}

export { getCustomerSession };
