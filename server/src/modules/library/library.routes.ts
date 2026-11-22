import { Router } from 'express';
import { dbContext, requireAuth, requirePlatformOwner } from '../../middleware/auth.js';
import { asyncHandler } from '../../middleware/error.js';
import { validate } from '../../middleware/validate.js';
import {
  createCourseSchema,
  createLessonSchema,
  createModuleSchema,
  createQuestionSchema,
  reorderLessonsSchema,
  reorderModulesSchema,
  submitQuizSchema,
  updateCourseSchema,
} from './library.schemas.js';
import {
  createCourse,
  createLesson,
  createModule,
  createQuestion,
  getCourse,
  listCourses,
  reorderLessons,
  reorderModules,
  submitQuiz,
  updateCourse,
} from './library.service.js';

export const libraryRouter = Router();

libraryRouter.use(requireAuth);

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

libraryRouter.post(
  '/lessons/:id/questions',
  requirePlatformOwner,
  validate(createQuestionSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await createQuestion(req.params.id, req.body));
  }),
);
