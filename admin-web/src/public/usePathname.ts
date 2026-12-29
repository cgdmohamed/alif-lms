import { useSyncExternalStore } from 'react';

export function subscribePath(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}

/** Live browser pathname, with a stable fallback for static prerendering. */
export function usePathname(fallback = '/'): string {
  return useSyncExternalStore(
    subscribePath,
    () => (typeof window !== 'undefined' ? window.location.pathname : fallback),
    () => fallback,
  );
}
