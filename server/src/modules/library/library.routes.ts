import { unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  LessonType,
  MembershipRole,
  type CourseAccessRequestStatus,
} from '@prisma/client';
import { Router } from 'express';
import {
  dbContext,
  requireAuth,
  requirePlatformOwner,
  requireSchoolRole,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { badRequest, unauthorized } from '../../utils/http-error.js';
import { validate } from '../../middleware/validate.js';
import {
  accessRequestQuerySchema,
  courseAccessRequestSchema,
  createCategorySchema,
  createCourseSchema,
  createLessonSchema,
  createModuleSchema,
  createQuestionSchema,
  gradeActivityRunSchema,
  createSubmissionSchema,
  gradeSubmissionSchema,
  listCoursesQuerySchema,
  listQuerySchema,
  resolveAccessRequestSchema,
  updateQuestionSchema,
  reorderLessonsSchema,
  reorderModulesSchema,
  submitQuizSchema,
  updateCourseSchema,
  updateLessonSchema,
} from './library.schemas.js';
import {
  completeContentLesson,
  createCategory,
  createCourse,
  createLiveLesson,
  createLesson,
  createModule,
  createQuestion,
  deleteLesson,
  deleteQuestion,
  getCatalogCourse,
  getCourse,
  getLatestQuizResult,
  getQuestionDefinition,
  listCategories,
  listCourses,
  reorderLessons,
  reorderModules,
  requireLessonForVideo,
  setCourseCover,
  setLessonVideo,
  submitQuiz,
  updateCourse,
  updateLesson,
  updateQuestion,
} from './library.service.js';
import {
  createCourseAccessRequest,
  listCourseAccessRequests,
  listMyCourseAccessRequests,
  resolveCourseAccessRequest,
} from './access-request.service.js';
import { listMyCourseAssignments } from './my-course-assignments.service.js';
import { listMyQuizzes } from './my-quizzes.service.js';
import { SUBMISSION_KEY_PATTERN, submissionUpload } from './submission-upload.js';
import {
  createSubmission,
  getMySubmission,
  getSubmissionFileKey,
  gradeSubmission,
  listAssignmentSubmissions,
} from './submission.service.js';
import { gradeActivityRun, listPendingActivityRuns } from './attempt-run.service.js';
import { MEDIA_KEY_PATTERN, mediaDirPath, videoUpload } from './video-upload.js';
import { coverTypeForFilename, coverUpload } from './cover-upload.js';
import { ATTACHMENT_KEY_PATTERN, attachmentUpload } from './lesson-attachment-upload.js';
import {
  createLessonAttachment,
  deleteLessonAttachment,
  getLessonAttachmentFile,
  listLessonAttachments,
  requireLessonForAttachment,
} from './lesson-attachment.service.js';

export const libraryRouter = Router();

libraryRouter.use(requireAuth);

/** Quiz lessons the signed-in user is allowed to open, with course/module labels. */
libraryRouter.get(
  '/quizzes/me',
  asyncHandler(async (req, res) => {
    res.json(await listMyQuizzes(dbContext(req)));
  }),
);

/** Assignment content items the signed-in user is allowed to open. */
libraryRouter.get(
  '/assignments/me',
  asyncHandler(async (req, res) => {
    res.json(await listMyCourseAssignments(dbContext(req)));
  }),
);

libraryRouter.get(
  '/courses',
  validate(listCoursesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, pageSize, categoryId } = req.query as unknown as {
      page: number;
      pageSize: number;
      categoryId?: string;
    };
    res.json(await listCourses(dbContext(req), { page, pageSize }, categoryId));
  }),
);

/** Published metadata for catalog cards; never returns gated course content. */
libraryRouter.get(
  '/catalog/courses/:id',
  asyncHandler(async (req, res) => {
    res.json(await getCatalogCourse(req.params.id, dbContext(req)));
  }),
);

libraryRouter.post(
  '/courses/:id/access-request',
  requireSchoolRole(MembershipRole.SCHOOL_ADMIN),
  validate(courseAccessRequestSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createCourseAccessRequest(req.params.id, req.body, dbContext(req)));
  }),
);

libraryRouter.get(
  '/access-requests/mine',
  requireSchoolRole(MembershipRole.SCHOOL_ADMIN),
  asyncHandler(async (req, res) => {
    res.json(await listMyCourseAccessRequests(dbContext(req)));
  }),
);

libraryRouter.get(
  '/access-requests',
  requirePlatformOwner,
  validate(accessRequestQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, pageSize, status, schoolId } = req.query as unknown as {
      page: number;
      pageSize: number;
      status?: CourseAccessRequestStatus;
      schoolId?: string;
    };
    res.json(await listCourseAccessRequests(dbContext(req), { page, pageSize }, { status, schoolId }));
  }),
);

libraryRouter.patch(
  '/access-requests/:id',
  requirePlatformOwner,
  validate(resolveAccessRequestSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.json(await resolveCourseAccessRequest(req.params.id, req.body, req.auth.userId));
  }),
);

libraryRouter.post(
  '/lessons/:id/complete',
  requireSchoolRole(MembershipRole.STUDENT),
  asyncHandler(async (req, res) => {
    res.json(await completeContentLesson(req.params.id, dbContext(req)));
  }),
);

/** Latest submitted attempt, including the post-submission answer review. */
libraryRouter.get(
  '/lessons/:id/quiz/result',
  asyncHandler(async (req, res) => {
    res.json(await getLatestQuizResult(req.params.id, dbContext(req)));
  }),
);

/** Graded on the server; correct answers are disclosed only in this response. */
libraryRouter.post(
  '/lessons/:id/quiz/submit',
  validate(submitQuizSchema),
  asyncHandler(async (req, res) => {
    res.json(await submitQuiz(req.params.id, req.body, dbContext(req)));
  }),
);

/** Assignment hand-ins. Text is a multipart field so one request can carry a file too. */
libraryRouter.post(
  '/lessons/:id/submissions',
  submissionUpload.single('file'),
  validate(createSubmissionSchema),
  asyncHandler(async (req, res) => {
    if (!req.file && !req.body.text?.trim()) throw badRequest('أدخل إجابة أو أرفق ملفاً');
    const file = req.file
      ? { key: req.file.filename, name: req.file.originalname }
      : undefined;
    try {
      const result = await createSubmission(
        req.params.id,
        req.body,
        file,
        dbContext(req),
      );
      if (result.previousFileKey) {
        await unlink(path.join(mediaDirPath, result.previousFileKey)).catch(() => undefined);
      }
      res.status(201).json(result.submission);
    } catch (error) {
      if (req.file) await unlink(req.file.path).catch(() => undefined);
      throw error;
    }
  }),
);

libraryRouter.get(
  '/lessons/:id/submissions/me',
  asyncHandler(async (req, res) => {
    res.json(await getMySubmission(req.params.id, dbContext(req)));
  }),
);

libraryRouter.get(
  '/lessons/:id/submissions',
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await listAssignmentSubmissions(
        req.params.id,
        dbContext(req),
        req.query as unknown as { page: number; pageSize: number },
      ),
    );
  }),
);

libraryRouter.patch(
  '/submissions/:id/grade',
  validate(gradeSubmissionSchema),
  asyncHandler(async (req, res) => {
    res.json(await gradeSubmission(req.params.id, req.body, dbContext(req)));
  }),
);

libraryRouter.get(
  '/attempt-runs/pending',
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await listPendingActivityRuns(
        dbContext(req),
        req.query as unknown as { page: number; pageSize: number },
      ),
    );
  }),
);

/** Open/non-auto-graded activity runs use the same grading controls as assignments. */
libraryRouter.patch(
  '/attempt-runs/:id/grade',
  validate(gradeActivityRunSchema),
  asyncHandler(async (req, res) => {
    res.json(await gradeActivityRun(req.params.id, req.body, dbContext(req)));
  }),
);

/** Authenticated download: raw storage keys are never exposed as public URLs. */
libraryRouter.get(
  '/submissions/:id/file',
  asyncHandler(async (req, res) => {
    const { key, name } = await getSubmissionFileKey(req.params.id, dbContext(req));
    if (!SUBMISSION_KEY_PATTERN.test(key)) throw badRequest('مفتاح الملف غير صالح');
    const safeName = path.basename(name).replace(/[\r\n"]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(key, { root: mediaDirPath, dotfiles: 'deny' });
  }),
);

/** Downloadable lesson files: metadata is public to licensed readers, keys never are. */
libraryRouter.get(
  '/lessons/:id/attachments',
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await listLessonAttachments(
        req.params.id,
        dbContext(req),
        req.query as unknown as { page: number; pageSize: number },
      ),
    );
  }),
);

libraryRouter.post(
  '/lessons/:id/attachments',
  requirePlatformOwner,
  asyncHandler(async (req, _res, next) => {
    await requireLessonForAttachment(req.params.id);
    next();
  }),
  attachmentUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('اختر ملفاً أولاً');
    if (!ATTACHMENT_KEY_PATTERN.test(req.file.filename)) {
      await unlink(req.file.path).catch(() => undefined);
      throw badRequest('نوع الملف غير مدعوم كمرفق درس');
    }
    try {
      res.status(201).json(
        await createLessonAttachment(req.params.id, {
          key: req.file.filename,
          name: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
        }),
      );
    } catch (error) {
      await unlink(req.file.path).catch(() => undefined);
      throw error;
    }
  }),
);

libraryRouter.delete(
  '/attachments/:id',
  requirePlatformOwner,
  asyncHandler(async (req, res) => {
    const attachment = await deleteLessonAttachment(req.params.id);
    await unlink(path.join(mediaDirPath, attachment.fileKey)).catch(() => undefined);
    res.json({ id: attachment.id });
  }),
);

libraryRouter.get(
  '/attachments/:id/file',
  asyncHandler(async (req, res) => {
    const { key, name } = await getLessonAttachmentFile(req.params.id, dbContext(req));
    if (!ATTACHMENT_KEY_PATTERN.test(key)) throw badRequest('مفتاح الملف غير صالح');
    const safeName = path.basename(name).replace(/[\r\n"]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(key, { root: mediaDirPath, dotfiles: 'deny' });
  }),
);

libraryRouter.get(
  '/courses/:id',
  asyncHandler(async (req, res) => {
    res.json(await getCourse(req.params.id, dbContext(req)));
  }),
);

libraryRouter.patch(
  '/courses/:courseId/modules/reorder',
  requirePlatformOwner,
  validate(reorderModulesSchema),
  asyncHandler(async (req, res) => {
    res.json(await reorderModules(req.params.courseId, req.body.orderedIds));
  }),
);

libraryRouter.patch(
  '/modules/:moduleId/lessons/reorder',
  requirePlatformOwner,
  validate(reorderLessonsSchema),
  asyncHandler(async (req, res) => {
    res.json(await reorderLessons(req.params.moduleId, req.body.orderedIds));
  }),
);

/** Shared category lookup; any authenticated member can read it, only the owner can add. */
libraryRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    res.json(await listCategories());
  }),
);

libraryRouter.post(
  '/categories',
  requirePlatformOwner,
  validate(createCategorySchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createCategory(req.body, req.auth.userId));
  }),
);

/**
 * Course creation is a single multipart request so a course is never saved
 * without its cover and the client never handles the raw storage key.
 * Multipart bodies arrive as strings — normalize the typed fields before
 * the zod schema sees them (review fix: booleans and numbers from FormData
 * are always strings).
 */
libraryRouter.post(
  '/courses',
  requirePlatformOwner,
  coverUpload.single('cover'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw badRequest('ارفع غلاف الدورة أولاً');
    try {
      if (!MEDIA_KEY_PATTERN.test(file.filename)) {
        throw badRequest('صيغة غلاف الدورة غير مدعومة');
      }
      const body = { ...req.body } as Record<string, unknown>;
      if (body.directPurchaseEnabled !== undefined) {
        body.directPurchaseEnabled = body.directPurchaseEnabled === 'true' || body.directPurchaseEnabled === true;
      }
      if (body.directPriceHalalas !== undefined && typeof body.directPriceHalalas === 'string') {
        body.directPriceHalalas = Number(body.directPriceHalalas);
      }
      if (body.directPeriodMonths !== undefined && typeof body.directPeriodMonths === 'string') {
        body.directPeriodMonths = Number(body.directPeriodMonths);
      }
      const parsed = createCourseSchema.safeParse(body);
      if (!parsed.success) {
        throw badRequest('بيانات غير صحيحة', parsed.error.flatten());
      }
      if (!req.auth) throw unauthorized();
      res.status(201).json(
        await createCourse(parsed.data, req.auth.userId, {
          key: file.filename,
          type: coverTypeForFilename(file.originalname),
        }),
      );
    } catch (error) {
      await unlink(file.path).catch(() => undefined);
      throw error;
    }
  }),
);

libraryRouter.post(
  '/courses/:id/cover',
  requirePlatformOwner,
  coverUpload.single('cover'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw badRequest('ارفع غلاف الدورة أولاً');
    try {
      if (!MEDIA_KEY_PATTERN.test(file.filename)) {
        throw badRequest('صيغة غلاف الدورة غير مدعومة');
      }
      if (!req.auth) throw unauthorized();
      res.json(
        await setCourseCover(req.params.id, {
          key: file.filename,
          type: coverTypeForFilename(file.originalname),
        }, req.auth.userId),
      );
    } catch (error) {
      await unlink(file.path).catch(() => undefined);
      throw error;
    }
  }),
);

libraryRouter.patch(
  '/courses/:id',
  requirePlatformOwner,
  validate(updateCourseSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateCourse(req.params.id, req.body));
  }),
);

libraryRouter.post(
  '/courses/:id/modules',
  requirePlatformOwner,
  validate(createModuleSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createModule(req.params.id, req.body));
  }),
);

libraryRouter.post(
  '/modules/:id/lessons',
  requirePlatformOwner,
  validate(createLessonSchema),
  asyncHandler(async (req, res) => {
    const lesson = req.body;
    if (lesson.type === LessonType.LIVE) {
      if (!req.auth) throw unauthorized();
      res.status(201).json(await createLiveLesson(req.params.id, lesson, req.auth));
      return;
    }
    res.status(201).json(await createLesson(req.params.id, lesson));
  }),
);

libraryRouter.patch(
  '/lessons/:id',
  requirePlatformOwner,
  validate(updateLessonSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateLesson(req.params.id, req.body));
  }),
);

libraryRouter.delete(
  '/lessons/:id',
  requirePlatformOwner,
  asyncHandler(async (req, res) => {
    res.json(await deleteLesson(req.params.id));
  }),
);

libraryRouter.post(
  '/lessons/:id/video',
  requirePlatformOwner,
  asyncHandler(async (req, _res, next) => {
    await requireLessonForVideo(req.params.id);
    next();
  }),
  videoUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('اختر ملف فيديو أولاً');
    try {
      res.json(await setLessonVideo(req.params.id, req.file.filename));
    } catch (error) {
      await unlink(req.file.path).catch(() => undefined);
      throw error;
    }
  }),
);

libraryRouter.post(
  '/lessons/:id/questions',
  requirePlatformOwner,
  validate(createQuestionSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createQuestion(req.params.id, req.body));
  }),
);

libraryRouter.get(
  '/questions/:id/definition',
  requirePlatformOwner,
  asyncHandler(async (req, res) => {
    res.json(await getQuestionDefinition(req.params.id));
  }),
);

libraryRouter.patch(
  '/questions/:id',
  requirePlatformOwner,
  validate(updateQuestionSchema),
  asyncHandler(async (req, res) => {
    res.json(await updateQuestion(req.params.id, req.body));
  }),
);

libraryRouter.delete(
  '/questions/:id',
  requirePlatformOwner,
  asyncHandler(async (req, res) => {
    res.json(await deleteQuestion(req.params.id));
  }),
);
