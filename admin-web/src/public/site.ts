import { isCourseDetailPath } from './courseUrl';

export const MARKETING_ROUTES = [
  { path: '/', priority: '1.0', changefreq: 'weekly' },
  { path: '/for-individuals', priority: '0.9', changefreq: 'weekly' },
  { path: '/for-schools', priority: '0.9', changefreq: 'weekly' },
  { path: '/about', priority: '0.6', changefreq: 'monthly' },
  { path: '/faq', priority: '0.6', changefreq: 'weekly' },
  { path: '/contact', priority: '0.7', changefreq: 'monthly' },
] as const;

export type MarketingRoutePath = (typeof MARKETING_ROUTES)[number]['path'];

export const LEGAL_ROUTES = [
  '/terms',
  '/privacy',
  '/refund-policy',
  '/registration-policy',
  '/recording-policy',
  '/digital-conduct',
] as const;

const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:4000/api/v1';
export const MARKETING_API_ORIGIN = new URL(API_URL).origin;

/** Absolute canonical/Open Graph URLs; in local dev fall back to the browser origin. */
export function siteOrigin(): string {
  if (SITE_URL) return SITE_URL;
  if (typeof window !== 'undefined') return window.location.origin;
  return 'http://localhost:5173';
}

export function absoluteUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const origin = siteOrigin();
  return origin ? `${origin}${normalized}` : normalized;
}

export function isNoIndexPath(pathname: string): boolean {
  const path = pathname.replace(/\/$/, '') || '/';
  if (path === '/individuals' || path.startsWith('/individuals/')) {
    // Single-course pages are the only indexable part of the storefront.
    return !isCourseDetailPath(path);
  }
  if (path === '/admin' || path.startsWith('/admin/')) return true;
  return false;
}
