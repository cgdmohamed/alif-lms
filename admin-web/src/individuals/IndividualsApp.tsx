import { useCallback, useEffect, useState } from 'react';

import { CatalogPage } from './pages/CatalogPage';
import { CourseDetailPage } from './pages/CourseDetailPage';
import { SignupPage } from './pages/SignupPage';
import { LoginPage } from './pages/LoginPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { ActivationPage } from './pages/ActivationPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { MyOrdersPage } from './pages/MyOrdersPage';
import { StorefrontHeader } from './components/StorefrontHeader';
import { StorefrontFooter } from './components/StorefrontFooter';
import { getCustomerSession } from './api';

/** Navigate within the SPA without a full page reload. */
export function navigate(path: string): void {
  history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

type Route =
  | { page: 'catalog' }
  | { page: 'course'; courseId: string }
  | { page: 'signup' }
  | { page: 'login' }
  | { page: 'verify-email'; token: string }
  | { page: 'activation'; token: string }
  | { page: 'forgot-password' }
  | { page: 'reset-password'; token: string }
  | { page: 'checkout'; courseId: string }
  | { page: 'orders' };

function parseRoute(): Route {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  if (path === '/individuals' || path === '/individuals/') return { page: 'catalog' };
  if (path.startsWith('/individuals/courses/')) {
    return { page: 'course', courseId: path.split('/')[3] ?? '' };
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
  if (path === '/individuals/orders') return { page: 'orders' };
  return { page: 'catalog' };
}

export default function IndividualsApp() {
  const [route, setRoute] = useState<Route>(() => parseRoute());
  const [authTick, setAuthTick] = useState(0);

  useEffect(() => {
    const handler = () => setRoute(parseRoute());
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);

  const refreshAuth = useCallback(() => setAuthTick((v) => v + 1), []);

  const page = (() => {
    switch (route.page) {
      case 'catalog': return <CatalogPage />;
      case 'course': return <CourseDetailPage courseId={route.courseId} />;
      case 'signup': return <SignupPage onAuth={refreshAuth} />;
      case 'login': return <LoginPage onAuth={refreshAuth} />;
      case 'verify-email': return <VerifyEmailPage token={route.token} />;
      case 'activation': return <ActivationPage token={route.token} />;
      case 'forgot-password': return <ForgotPasswordPage />;
      case 'reset-password': return <ResetPasswordPage token={route.token} />;
      case 'checkout': return <CheckoutPage courseId={route.courseId} onAuth={refreshAuth} />;
      case 'orders': return <MyOrdersPage />;
      default: return <CatalogPage />;
    }
  })();

  return (
    <div dir="rtl" className="min-h-screen bg-[#eef2ff] text-[#1e1b4b]" key={authTick}>
      <StorefrontHeader />
      <main className="mx-auto w-full max-w-5xl px-4 pb-16 pt-8">{page}</main>
      <StorefrontFooter />
    </div>
  );
}

export { getCustomerSession };
