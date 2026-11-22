import { unlink } from 'node:fs/promises';
import { Router } from 'express';
import { dbContext, requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { badRequest } from '../../utils/http-error.js';
import { validate } from '../../middleware/validate.js';
import {
  createCourseSchema,
  createLessonSchema,
  createModuleSchema,
  createQuestionSchema,
  updateQuestionSchema,
  reorderLessonsSchema,
  reorderModulesSchema,
  submitQuizSchema,
  updateCourseSchema,
  updateLessonSchema,
} from './library.schemas.js';
import {
  createCourse,
  createLesson,
  createModule,
  createQuestion,
  deleteLesson,
  deleteQuestion,
  getCourse,
  listCourses,
  reorderLessons,
  reorderModules,
  requireLessonForVideo,
  setLessonVideo,
  submitQuiz,
  updateCourse,
  updateLesson,
  updateQuestion,
} from './library.service.js';
import { listMyQuizzes } from './my-quizzes.service.js';
import { videoUpload } from './video-upload.js';

export const libraryRouter = Router();

libraryRouter.use(requireAuth);

/** Quiz lessons the signed-in user is allowed to open, with course/module labels. */
libraryRouter.get(
  '/quizzes/me',
  asyncHandler(async (req, res) => {
    res.json(await listMyQuizzes(dbContext(req)));
  }),
);

libraryRouter.get(
  '/courses',
  asyncHandler(async (req, res) => {
    res.json(await listCourses(dbContext(req)));
  }),
);

/** Graded on the server; the client never receives correctIndex. */
libraryRouter.post(
  '/lessons/:id/quiz/submit',
  validate(submitQuizSchema),
  asyncHandler(async (req, res) => {
    res.json(await submitQuiz(req.params.id, req.body, dbContext(req)));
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

libraryRouter.post(
  '/courses',
  requirePlatformOwner,
  validate(createCourseSchema),
  asyncHandler(async (req, res) => {
    if (!req.auth) return;
    res.status(201).json(await createCourse(req.body, req.auth.userId));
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
    res.status(201).json(await createLesson(req.params.id, req.body));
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
