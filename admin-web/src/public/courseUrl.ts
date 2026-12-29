/** Public URL helpers for single-course pages (`/individuals/courses/<slug>`). */

const COURSE_DETAIL_PATH = /^\/individuals\/courses\/([^/]+)$/;

function normalizePath(pathname: string): string {
  return pathname.replace(/\/$/, '') || '/';
}

/** Encoded href for a course slug; Arabic slugs stay safe in links and canonicals. */
export function courseUrl(slug: string): string {
  return `/individuals/courses/${encodeURIComponent(slug)}`;
}

/** True only for a single-course detail URL (indexable), not `/individuals/*` sub-flows. */
export function isCourseDetailPath(pathname: string): boolean {
  return COURSE_DETAIL_PATH.test(normalizePath(pathname));
}

/** Decoded course slug from a detail URL, or null for other paths. */
export function parseCourseSlug(pathname: string): string | null {
  const match = COURSE_DETAIL_PATH.exec(normalizePath(pathname));
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}
