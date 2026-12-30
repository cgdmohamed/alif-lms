import { describe, expect, it } from 'vitest';
import { courseUrl, isCourseDetailPath, parseCourseSlug } from '../../admin-web/src/public/courseUrl.js';
import { parsePublicRoute, ROUTE_PATHS } from '../../admin-web/src/public/route.js';
import { isNoIndexPath } from '../../admin-web/src/public/site.js';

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
    expect(parsePublicRoute('/refund-policy')).toBe('refund-policy');
    expect(parsePublicRoute('/registration-policy')).toBe('registration-policy');
    expect(parsePublicRoute('/recording-policy')).toBe('recording-policy');
    expect(parsePublicRoute('/digital-conduct')).toBe('digital-conduct');
  });

  it('keeps customer SPA subroutes and returns 404 for unknown paths', () => {
    expect(parsePublicRoute('/individuals/courses/123')).toBe('storefront');
    expect(parsePublicRoute('/does-not-exist')).toBe('not-found');
  });

  it('encodes course slugs and only indexes single-course storefront URLs', () => {
    const slug = 'أساسيات-البرمجة';
    const path = courseUrl(slug);
    expect(path).toBe('/individuals/courses/%D8%A3%D8%B3%D8%A7%D8%B3%D9%8A%D8%A7%D8%AA-%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9');
    expect(parseCourseSlug(path)).toBe(slug);
    expect(isCourseDetailPath(path)).toBe(true);
    expect(isCourseDetailPath(`${path}/`)).toBe(true);
    expect(isNoIndexPath(path)).toBe(false);
    expect(isNoIndexPath('/individuals')).toBe(true);
    expect(isNoIndexPath('/individuals/login')).toBe(true);
    expect(isNoIndexPath('/individuals/checkout/123')).toBe(true);
    expect(isNoIndexPath('/individuals/courses/')).toBe(true);
  });
});
