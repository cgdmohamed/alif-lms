import { CourseStatus, LessonKind, LessonType, type Prisma } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { badRequest, notFound } from '../../utils/http-error.js';
import { publicMediaUrl } from '../library/video-upload.js';
import { resolvePublicLessonVideoUrl } from '../library/lesson-public.js';
import { sanitizeLessonContent } from '../library/lesson-content.js';
import { LESSON_VIDEO_KEY_PATTERN } from '../library/library.schemas.js';

/** KSA VAT on direct sales (halalas basis points), matching school invoices. */
export const DEFAULT_VAT_BASIS_POINTS = 1500;

/**
 * One shared money helper for direct sales. Entered prices already include VAT,
 * so the tax is taken out of the total rather than added to it (halalas integers).
 */
export function directTotals(unitPriceHalalas: number, quantity: number, vatBasisPoints: number) {
  const totalHalalas = unitPriceHalalas * quantity;
  const vatAmountHalalas = Math.round((totalHalalas * vatBasisPoints) / (10_000 + vatBasisPoints));
  return { subtotalHalalas: totalHalalas - vatAmountHalalas, vatAmountHalalas, totalHalalas };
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
const purchasableWhere = {
  status: CourseStatus.PUBLISHED,
  directPurchaseEnabled: true,
  directPriceHalalas: { not: null },
  directPeriodMonths: { not: null },
} satisfies Prisma.CourseWhereInput;

async function findPurchasable(tx: Tx, identifier: string) {
  const alias = await tx.courseSlug.findUnique({ where: { slug: identifier }, select: { courseId: true } });
  const resolvedId = alias?.courseId
    ?? (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier) ? identifier : null);
  return tx.course.findFirst({
    where: {
      ...purchasableWhere,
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
  modules: {
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      title: true,
      lessons: {
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
        select: { id: true, title: true, type: true, kind: true, durationSeconds: true, publicPreview: true },
      },
    },
  },
} satisfies Prisma.CourseSelect;

type PurchasableRow = Prisma.CourseGetPayload<{ select: typeof purchasableSelect }>;

function isPreviewLesson(lesson: { type: LessonType; kind: LessonKind; publicPreview: boolean }) {
  return lesson.publicPreview && lesson.kind === LessonKind.LESSON &&
    (lesson.type === LessonType.TEXT || lesson.type === LessonType.VIDEO);
}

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
      ? { modules: course.modules.map((module) => ({
          id: module.id,
          title: module.title,
          lessonCount: module.lessons.length,
          lessons: module.lessons.map((lesson) => ({
            id: lesson.id, title: lesson.title, kind: lesson.kind, type: lesson.type, publicPreview: isPreviewLesson(lesson),
          })),
        })) }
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
  const courses = await withSystem((tx) => tx.course.findMany({
    where: purchasableWhere, orderBy: { createdAt: 'desc' }, select: purchasableSelect,
  }));
  return courses.map((course) => toStorefrontCourse(course, false));
}

export async function getPurchasableCourse(slugOrId: string) {
  const course = await withSystem((tx) => findPurchasable(tx, slugOrId));
  if (!course) throw notFound('الدورة غير متاحة للشراء المباشر');
  return toStorefrontCourse(course, true);
}

async function readPreviewLesson(courseId: string, lessonId: string) {
  const lesson = await withSystem((tx) => tx.lesson.findFirst({
    where: {
      id: lessonId,
      publicPreview: true,
      kind: LessonKind.LESSON,
      type: { in: [LessonType.TEXT, LessonType.VIDEO] },
      module: { course: { id: courseId, ...purchasableWhere } },
    },
    select: { title: true, type: true, content: true, videoKey: true },
  }));
  if (!lesson) throw notFound('معاينة الدرس غير متاحة');
  return lesson;
}

export async function getLessonPreview(courseId: string, lessonId: string) {
  const lesson = await readPreviewLesson(courseId, lessonId);
  const video = lesson.type === LessonType.VIDEO ? resolvePublicLessonVideoUrl(lesson.videoKey) : null;
  return {
    title: lesson.title,
    content: sanitizeLessonContent(lesson.content),
    videoUrl: video?.startsWith('/media/')
      ? `/storefront/catalog/courses/${courseId}/lessons/${lessonId}/preview/video`
      : video,
  };
}

export async function getLessonPreviewVideoKey(courseId: string, lessonId: string) {
  const lesson = await readPreviewLesson(courseId, lessonId);
  if (lesson.type !== LessonType.VIDEO || !lesson.videoKey || !LESSON_VIDEO_KEY_PATTERN.test(lesson.videoKey)) {
    throw notFound('فيديو المعاينة غير متاح');
  }
  return lesson.videoKey;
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
