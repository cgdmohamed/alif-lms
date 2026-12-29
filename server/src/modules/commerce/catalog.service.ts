import { CourseStatus } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { badRequest, notFound } from '../../utils/http-error.js';
import { publicMediaUrl } from '../library/video-upload.js';

/** KSA VAT on direct sales (halalas basis points), matching school invoices. */
export const DEFAULT_VAT_BASIS_POINTS = 1500;

/** One shared money helper: subtotal, 15% VAT, total — halalas integers. */
export function directTotals(unitPriceHalalas: number, quantity: number, vatBasisPoints: number) {
  const subtotalHalalas = unitPriceHalalas * quantity;
  const vatAmountHalalas = Math.round((subtotalHalalas * vatBasisPoints) / 10_000);
  return { subtotalHalalas, vatAmountHalalas, totalHalalas: subtotalHalalas + vatAmountHalalas };
}

export type PurchasableCourse = {
  id: string;
  title: string;
  directPriceHalalas: number;
  directPeriodMonths: number;
};

/**
 * A course is purchasable only when published, enabled, and fully priced;
 * anything else must never appear in the storefront catalog.
 * `identifier` accepts the current slug, a previous slug (redirect alias), or a UUID.
 */
async function findPurchasable(tx: Tx, identifier?: string) {
  const where = {
    status: CourseStatus.PUBLISHED,
    directPurchaseEnabled: true,
    directPriceHalalas: { not: null },
    directPeriodMonths: { not: null },
  };
  if (!identifier) {
    return tx.course.findMany({ where, orderBy: { createdAt: 'desc' }, select: purchasableSelect });
  }
  const alias = await tx.courseSlug.findUnique({ where: { slug: identifier }, select: { courseId: true } });
  const resolvedId = alias?.courseId
    ?? (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier) ? identifier : null);
  return tx.course.findFirst({
    where: {
      ...where,
      OR: resolvedId ? [{ slug: identifier }, { id: resolvedId }] : [{ slug: identifier }],
    },
    select: purchasableSelect,
  });
}

const purchasableSelect = {
  id: true,
  slug: true,
  title: true,
  description: true,
  coverKey: true,
  coverUrl: true,
  targetAudience: true,
  lengthLabel: true,
  directPriceHalalas: true,
  directPeriodMonths: true,
  categories: { select: { category: { select: { name: true } } } },
  modules: { select: { title: true, lessons: { select: { durationSeconds: true } } } },
} as const;

type PurchasableRow = {
  id: string;
  slug: string | null;
  title: string;
  description: string | null;
  coverKey: string | null;
  coverUrl: string | null;
  targetAudience: string;
  lengthLabel: string;
  directPriceHalalas: number | null;
  directPeriodMonths: number | null;
  categories: Array<{ category: { name: string } }>;
  modules: Array<{ title: string; lessons: Array<{ durationSeconds: number | null }> }>;
};

/** Safe public DTO: metadata and pricing only — never content keys or specs. */
function toStorefrontCourse(course: PurchasableRow, withModules: boolean) {
  const unitPriceHalalas = course.directPriceHalalas as number;
  const periodMonths = course.directPeriodMonths as number;
  const { subtotalHalalas, vatAmountHalalas, totalHalalas } = directTotals(
    unitPriceHalalas,
    1,
    DEFAULT_VAT_BASIS_POINTS,
  );
  const lessonCount = course.modules.reduce((sum, module) => sum + module.lessons.length, 0);
  const durationSeconds = course.modules.reduce(
    (sum, module) => sum + module.lessons.reduce((inner, lesson) => inner + (lesson.durationSeconds ?? 0), 0),
    0,
  );
  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    description: course.description,
    coverUrl: course.coverKey ? publicMediaUrl(course.coverKey) : course.coverUrl,
    targetAudience: course.targetAudience,
    lengthLabel: course.lengthLabel,
    categories: course.categories.map((link) => link.category.name),
    moduleCount: course.modules.length,
    lessonCount,
    durationSeconds,
    ...(withModules
      ? { modules: course.modules.map((module) => ({ title: module.title, lessonCount: module.lessons.length })) }
      : {}),
    pricing: {
      unitPriceHalalas,
      vatBasisPoints: DEFAULT_VAT_BASIS_POINTS,
      subtotalHalalas,
      vatAmountHalalas,
      totalHalalas,
      periodMonths,
    },
  };
}

export async function listPurchasableCourses() {
  const courses = await withSystem((tx) => findPurchasable(tx));
  return (courses as PurchasableRow[]).map((course) => toStorefrontCourse(course, false));
}

export async function getPurchasableCourse(slugOrId: string) {
  const course = await withSystem((tx) => findPurchasable(tx, slugOrId));
  if (!course) throw notFound('الدورة غير متاحة للشراء المباشر');
  return toStorefrontCourse(course as PurchasableRow, true);
}

/** Used by order creation: the priced course or a clear Arabic rejection. */
export async function assertPurchasable(tx: Tx, courseId: string): Promise<PurchasableCourse> {
  const course = await tx.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, status: true, directPurchaseEnabled: true, directPriceHalalas: true, directPeriodMonths: true },
  });
  if (
    !course ||
    course.status !== CourseStatus.PUBLISHED ||
    !course.directPurchaseEnabled ||
    course.directPriceHalalas == null ||
    course.directPeriodMonths == null
  ) {
    throw badRequest('هذه الدورة غير متاحة للشراء المباشر');
  }
  return {
    id: course.id,
    title: course.title,
    directPriceHalalas: course.directPriceHalalas,
    directPeriodMonths: course.directPeriodMonths,
  };
}
