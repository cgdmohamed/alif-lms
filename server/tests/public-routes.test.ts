import { describe, expect, it } from 'vitest';
import { parsePublicRoute, ROUTE_PATHS } from '../../admin-web/src/public/route.js';

describe('public marketing routes', () => {
  it('resolves every configured path, including legal pages', () => {
    for (const [route, path] of Object.entries(ROUTE_PATHS)) {
      expect(parsePublicRoute(path)).toBe(route);
      expect(parsePublicRoute(`${path}/`)).toBe(route);
    }
  });

  it('resolves legal URLs to their legal page rather than 404', () => {
    expect(parsePublicRoute('/terms')).toBe('terms');
    expect(parsePublicRoute('/privacy')).toBe('privacy');
    expect(parsePublicRoute('/registration-policy')).toBe('registration-policy');
    expect(parsePublicRoute('/recording-policy')).toBe('recording-policy');
    expect(parsePublicRoute('/digital-conduct')).toBe('digital-conduct');
  });

  it('keeps customer SPA subroutes and returns 404 for unknown paths', () => {
    expect(parsePublicRoute('/individuals/courses/123')).toBe('storefront');
    expect(parsePublicRoute('/does-not-exist')).toBe('not-found');
  });
});
