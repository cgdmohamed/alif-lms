export type PublicRoute =
  | 'home'
  | 'for-individuals'
  | 'for-schools'
  | 'about'
  | 'faq'
  | 'contact'
  | 'terms'
  | 'privacy'
  | 'refund-policy'
  | 'registration-policy'
  | 'recording-policy'
  | 'digital-conduct'
  | 'storefront'
  | 'not-found';

export type LegalRoute = Extract<
  PublicRoute,
  'terms' | 'privacy' | 'refund-policy' | 'registration-policy' | 'recording-policy' | 'digital-conduct'
>;

export const LEGAL_PATHS: Record<LegalRoute, string> = {
  terms: '/terms',
  privacy: '/privacy',
  'refund-policy': '/refund-policy',
  'registration-policy': '/registration-policy',
  'recording-policy': '/recording-policy',
  'digital-conduct': '/digital-conduct',
};

export const ROUTE_PATHS: Record<PublicRoute, string> = {
  home: '/',
  'for-individuals': '/for-individuals',
  'for-schools': '/for-schools',
  about: '/about',
  faq: '/faq',
  contact: '/contact',
  ...LEGAL_PATHS,
  storefront: '/individuals',
  'not-found': '/404',
};

const ROUTE_BY_PATH = new Map<string, PublicRoute>(
  (Object.entries(ROUTE_PATHS) as Array<[PublicRoute, string]>).map(([route, path]) => [path, route]),
);

/** Single source of truth for public path -> page resolution, including legal pages. */
export function parsePublicRoute(pathname: string): PublicRoute {
  const path = pathname.replace(/\/$/, '') || '/';
  const exact = ROUTE_BY_PATH.get(path);
  if (exact) return exact;
  if (path.startsWith('/individuals/')) return 'storefront';
  return 'not-found';
}
