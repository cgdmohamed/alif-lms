import type { Tx } from '../../db.js';

const MAX_SLUG_LENGTH = 160;

/**
 * Arabic/ASCII URL-safe slug for a course title. Kept in sync with the
 * backfill function in prisma/migrations/20261229000000_course_slugs.
 */
export function slugifyCourseTitle(title: string): string {
  const slug = title
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // tashkeel + tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/[^\p{Script=Arabic}a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');
  return slug || 'course';
}

async function slugOwner(tx: Tx, slug: string): Promise<string | null> {
  const current = await tx.course.findFirst({ where: { slug }, select: { id: true } });
  if (current) return current.id;
  const alias = await tx.courseSlug.findUnique({ where: { slug }, select: { courseId: true } });
  return alias?.courseId ?? null;
}

/** Picks a unique slug for a course, falling back to a short ID suffix on collisions. */
export async function uniqueCourseSlug(tx: Tx, courseId: string, title: string): Promise<string> {
  const base = slugifyCourseTitle(title);
  const suffix = courseId.replace(/-/g, '').slice(0, 8);
  const candidates = [base, `${base}-${suffix}`];
  for (const candidate of candidates) {
    const owner = await slugOwner(tx, candidate);
    if (!owner || owner === courseId) return candidate;
  }
  for (let attempt = 2; attempt < 100; attempt += 1) {
    const candidate = `${base}-${suffix}-${attempt}`;
    const owner = await slugOwner(tx, candidate);
    if (!owner || owner === courseId) return candidate;
  }
  return `${base}-${courseId.replace(/-/g, '')}`;
}

/**
 * Assigns a course's canonical slug and keeps the previous slug as a redirect
 * alias, so links shared before a title change keep working.
 */
export async function assignCourseSlug(tx: Tx, courseId: string, title: string): Promise<string> {
  const slug = await uniqueCourseSlug(tx, courseId, title);
  const existing = await tx.course.findUnique({ where: { id: courseId }, select: { slug: true } });
  if (existing?.slug && existing.slug !== slug) {
    await tx.courseSlug.upsert({
      where: { slug: existing.slug },
      update: { courseId },
      create: { slug: existing.slug, courseId },
    });
  }
  // The new canonical slug must not linger as a redirect alias.
  await tx.courseSlug.deleteMany({ where: { slug } });
  await tx.course.update({ where: { id: courseId }, data: { slug } });
  return slug;
}
