import path from 'node:path';
import { CourseStatus, LessonKind, LessonType } from '@prisma/client';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import { assertCourseContentAccess } from '../billing/license-access.service.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import { toPublicAttachment, type PublicLessonAttachment } from './lesson-public.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';

export type LessonAttachmentFile = {
  key: string;
  name: string;
  mimeType?: string | null;
  sizeBytes: number;
};

type LessonWithCourse = {
  id: string;
  kind: LessonKind;
  type: LessonType;
  module: { course: { id: string; status: CourseStatus } };
};

async function findLesson(tx: Tx, lessonId: string): Promise<LessonWithCourse> {
  const lesson = await tx.lesson.findUnique({
    where: { id: lessonId },
    include: { module: { include: { course: { select: { id: true, status: true } } } } },
  });
  if (!lesson) throw notFound('الدرس غير موجود');
  return lesson;
}

async function assertReadable(tx: Tx, lesson: LessonWithCourse, ctx: DbContext) {
  if (ctx.isPlatform) return;
  if (lesson.module.course.status !== CourseStatus.PUBLISHED) {
    throw forbidden('هذا الدرس غير متاح');
  }
  await assertCourseContentAccess(tx, ctx, lesson.module.course.id);
}

/** Attachments belong to regular lessons only; live recordings and content items are rejected. */
function assertAttachmentTarget(lesson: Pick<LessonWithCourse, 'kind' | 'type'>) {
  if (lesson.kind !== LessonKind.LESSON || lesson.type === LessonType.LIVE_RECORDING) {
    throw badRequest('المرفقات متاحة لدروس الفيديو والنص فقط');
  }
}

/** Called before multer writes a file so rejected targets cannot leave orphaned media. */
export async function requireLessonForAttachment(lessonId: string) {
  await withSystem(async (tx) => {
    assertAttachmentTarget(await findLesson(tx, lessonId));
  });
}

export function listLessonAttachments(lessonId: string, ctx: DbContext, paging: Pagination) {
  return withDb(ctx, async (tx) => {
    await assertReadable(tx, await findLesson(tx, lessonId), ctx);
    const [rows, total] = await Promise.all([
      tx.lessonAttachment.findMany({
        where: { lessonId },
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
          createdAt: true,
        },
      }),
      tx.lessonAttachment.count({ where: { lessonId } }),
    ]);
    return paginate(rows.map(toPublicAttachment), total, paging);
  });
}

export function createLessonAttachment(
  lessonId: string,
  file: LessonAttachmentFile,
): Promise<PublicLessonAttachment> {
  return withSystem(async (tx) => {
    assertAttachmentTarget(await findLesson(tx, lessonId));
    const attachment = await tx.lessonAttachment.create({
      data: {
        lessonId,
        fileName: path.basename(file.name),
        fileKey: file.key,
        mimeType: file.mimeType ?? null,
        sizeBytes: file.sizeBytes,
      },
      select: {
        id: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
      },
    });
    return toPublicAttachment(attachment);
  });
}

/** Returns the private key only to the route that removes the file from disk. */
export function deleteLessonAttachment(attachmentId: string) {
  return withSystem(async (tx) => {
    const attachment = await tx.lessonAttachment.findUnique({
      where: { id: attachmentId },
      select: { id: true, fileKey: true },
    });
    if (!attachment) throw notFound('المرفق غير موجود');
    await tx.lessonAttachment.delete({ where: { id: attachmentId } });
    return attachment;
  });
}

/** Authenticated download: the storage key never appears in a URL or response. */
export function getLessonAttachmentFile(attachmentId: string, ctx: DbContext) {
  return withDb(ctx, async (tx) => {
    const attachment = await tx.lessonAttachment.findUnique({
      where: { id: attachmentId },
      include: {
        lesson: { include: { module: { include: { course: { select: { id: true, status: true } } } } } },
      },
    });
    if (!attachment) throw notFound('المرفق غير موجود');
    await assertReadable(tx, attachment.lesson, ctx);
    return { key: attachment.fileKey, name: attachment.fileName };
  });
}
