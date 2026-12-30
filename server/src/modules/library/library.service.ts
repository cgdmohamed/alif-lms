import { randomUUID } from 'node:crypto';
import {
  ActivityResultStatus,
  CourseStatus,
  ExecutionMode,
  LessonKind,
  LessonType,
  LicenseStatus,
  LiveSessionStatus,
  MembershipRole,
  type CourseCoverType,
  type Lesson,
  type Prisma,
} from '@prisma/client';
import type { ActivityAnswer, ActivityAnswerSpec, ActivityConfig } from '@alif/activities';
import { withDb, withSystem, type DbContext, type Tx } from '../../db.js';
import {
  activityAnswerSpecSchema,
  activityConfigSchema,
  assertConfigSpecMatch,
} from '../activities/activity.schemas.js';
import {
  AnswerKindMismatchError,
  gradeActivity,
  InvalidActivityAnswerError,
} from '../activities/activity-engine.js';
import {
  assertCourseContentAccess,
  evaluateCourseAccess,
} from '../billing/license-access.service.js';
import { entitledCourseFilter } from '../individuals/individual-access.provider.js';
import { getDirectSchoolId } from '../individuals/direct-school.js';
import { badRequest, forbidden, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { createSessionInTx } from '../live/live.service.js';
import { notifyLiveSessionCreated } from '../notifications/notification.events.js';
import type { AuthContext } from '../../types/auth.js';
import { publicMediaUrl } from './video-upload.js';
import { removeStoredCover } from './cover-upload.js';
import { assignCourseSlug } from '../commerce/course-slug.js';
import type {
  CreateCategoryInput,
  CreateCourseInput,
  CreateLessonInput,
  CreateModuleInput,
  CreateQuestionInput,
  SubmitQuizInput,
  UpdateCourseInput,
  UpdateLessonInput,
  UpdateQuestionInput,
} from './library.schemas.js';
import { sanitizeLessonContent } from './lesson-content.js';
import { toPublicActivityConfig } from '../activities/activity-public.js';
import { resolvePublicLessonVideoUrl, toPublicLesson } from './lesson-public.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';

type CourseCoverInput = {
  key: string;
  type: CourseCoverType;
};

type CatalogCourse = {
  id: string;
  slug: string | null;
  title: string;
  description: string | null;
  coverUrl: string | null;
  coverKey: string | null;
  coverType: CourseCoverType;
  targetAudience: string;
  lengthLabel: string;
  status: CourseStatus;
  createdAt: Date;
  categories: Array<{ category: { id: string; name: string } }>;
};

const categoryInclude = {
  categories: {
    include: { category: { select: { id: true, name: true } } },
  },
} as const;

async function activeSeatTotals(tx: Tx, courseId: string, schoolId?: string) {
  const [global, school] = await Promise.all([
    tx.license.aggregate({
      where: { courseId, status: LicenseStatus.ACTIVE },
      _sum: { seats: true },
    }),
    schoolId
      ? tx.license.aggregate({
          where: { courseId, schoolId, status: LicenseStatus.ACTIVE },
          _sum: { seats: true },
        })
      : null,
  ]);
  return {
    totalStudents: global._sum.seats ?? 0,
    schoolStudents: school?._sum.seats ?? 0,
  };
}

/** Seat totals are global: run them with platform context so RLS cannot scope them to one school. */
async function courseSeats(courseId: string, schoolId?: string) {
  // Seat metering is license-based and meaningless for the direct tenant;
  // individual discovery shows entitlement state instead (plan correction 4).
  const directSchoolId = await getDirectSchoolId();
  if (schoolId && directSchoolId && schoolId === directSchoolId) {
    return { totalStudents: 0, schoolStudents: 0 };
  }
  return withSystem((tx) => activeSeatTotals(tx, courseId, schoolId));
}

function toCatalogCourse(
  course: CatalogCourse,
  seats: { totalStudents: number; schoolStudents: number },
) {
  const { coverKey, coverUrl, categories, ...rest } = course;
  return {
    ...rest,
    coverUrl: coverKey ? publicMediaUrl(coverKey) : coverUrl,
    categories: categories.map((link) => link.category),
    ...seats,
  };
}

export async function listCourses(ctx: DbContext, paging: Pagination, categoryId?: string) {
  const isStudent = !ctx.isPlatform && ctx.schoolRole === MembershipRole.STUDENT;
  const studentSchoolId = isStudent ? ctx.schoolId : undefined;
  // A signed-in student with no school must never fall back to the public catalog.
  if (isStudent && !studentSchoolId) return paginate([], 0, paging);

  // Unified plan (discovery audit): direct-tenant students discover courses
  // through entitlements — the license filter below would hide everything
  // for them. The per-row evaluateCourseAccess filter agrees because the
  // resolver dispatches on the same predicate.
  const directSchoolId = await getDirectSchoolId();
  const isDirectStudent = Boolean(
    studentSchoolId && directSchoolId && studentSchoolId === directSchoolId,
  );

  const now = new Date();
  const result = await withDb(ctx, async (tx) => {
    const where = {
      ...(ctx.isPlatform ? {} : { status: CourseStatus.PUBLISHED }),
      ...(categoryId ? { categories: { some: { categoryId } } } : {}),
      // Students only browse courses their school licenses; the assignment check
      // below narrows this further to courses actually opened to that student.
      // Direct-tenant students browse their entitled courses instead.
      ...(studentSchoolId
        ? isDirectStudent
          ? entitledCourseFilter(ctx.userId as string, now)
          : {
              licenses: {
                some: {
                  schoolId: studentSchoolId,
                  status: LicenseStatus.ACTIVE,
                  expiresAt: { gt: now },
                },
              },
            }
        : {}),
    };
    const findOptions = {
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { modules: true } },
        ...categoryInclude,
      },
    } as const;

    if (!studentSchoolId) {
      const [rows, total] = await Promise.all([
        tx.course.findMany({ ...findOptions, ...pageSkipTake(paging) }),
        tx.course.count({ where }),
      ]);
      return { rows, total };
    }

    // Use the same access evaluator as the content endpoint so the catalog never
    // advertises a course the student cannot actually open (missing assignment,
    // over-capacity license, etc.). Paging happens after that filter.
    const candidates = await tx.course.findMany(findOptions);
    const accessible: typeof candidates = [];
    for (const row of candidates) {
      const access = await evaluateCourseAccess(tx, {
        schoolId: studentSchoolId,
        courseId: row.id,
        userId: ctx.userId,
        schoolRole: ctx.schoolRole,
        requireAssignment: true,
      });
      if (access.allowed) accessible.push(row);
    }
    const { skip, take } = pageSkipTake(paging);
    return {
      rows: accessible.slice(skip, skip + take),
      total: accessible.length,
    };
  });
  const items = await Promise.all(
    result.rows.map(async (row) =>
      toCatalogCourse(row, await courseSeats(row.id, ctx.schoolId)),
    ),
  );
  return paginate(items, result.total, paging);
}

/**
 * Safe catalog detail for school readers: published metadata and seat counts only.
 * This deliberately never includes modules, lessons, raw keys or licensing tokens.
 */
export async function getCatalogCourse(courseId: string, ctx: DbContext) {
  const course = await withDb(ctx, async (tx) => {
    const row = await tx.course.findUnique({
      where: { id: courseId },
      include: categoryInclude,
    });
    if (!row || row.status !== CourseStatus.PUBLISHED) throw notFound('الدورة غير موجودة');
    return row;
  });
  return toCatalogCourse(course, await courseSeats(courseId, ctx.schoolId));
}

export async function getCourse(courseId: string, ctx: DbContext) {
  return withDb(ctx, async (tx) => {
    const course = await tx.course.findUnique({
      where: { id: courseId },
      include: {
        ...categoryInclude,
        modules: {
          orderBy: { order: 'asc' },
          include: {
            lessons: {
              orderBy: { order: 'asc' },
              include: {
                questions: {
                  orderBy: { order: 'asc' },
                  select: {
                    id: true,
                    prompt: true,
                    options: true,
                    points: true,
                    order: true,
                    activityKind: true,
                    activityConfig: true,
                    answerSpec: true,
                  },
                },
                attachments: {
                  orderBy: { createdAt: 'asc' },
                  select: {
                    id: true,
                    fileName: true,
                    mimeType: true,
                    sizeBytes: true,
                    createdAt: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!course) throw notFound('الدورة غير موجودة');
    if (!ctx.isPlatform) {
      if (course.status !== CourseStatus.PUBLISHED) throw forbidden('هذه الدورة غير متاحة');
      // Content is gated here, not only through /billing/access/:courseId.
      await assertCourseContentAccess(tx, ctx, courseId);
    }
    const publicCourse = toCatalogCourse(course, await courseSeats(courseId, ctx.schoolId));
    const learningProgress = ctx.schoolId && ctx.userId && ctx.schoolRole === MembershipRole.STUDENT
      ? await studentCourseProgress(tx, { schoolId: ctx.schoolId, studentId: ctx.userId, courseId }, course.modules)
      : undefined;
    return {
      ...publicCourse,
      ...(learningProgress ? { learningProgress } : {}),
      modules: course.modules.map((module) => ({
        ...module,
        lessons: module.lessons.map(({ questions, ...lesson }) => ({
          ...toPublicLesson(lesson),
          questions: questions.map(({ answerSpec, activityConfig, ...question }) => ({
            ...question,
            activityConfig: toPublicActivityConfig(activityConfig, answerSpec),
          })),
        })),
      })),
    };
  });
}

/** Stable context for a client retry key; live/group executions add their own scope. */
export function activityContextKey(input: {
  lessonId: string;
  mode: ExecutionMode;
  liveSessionId?: string;
  launchId?: string;
  groupKey?: string;
}): string {
  const parts = [input.lessonId, input.mode, input.liveSessionId ?? ''];
  // Older keys stay byte-identical when no launch is supplied.
  if (input.launchId) parts.push(input.launchId);
  parts.push(input.groupKey ?? '');
  return parts.join('|');
}

type StudentCourse = { schoolId: string; studentId: string; courseId: string };

async function studentCourseProgress(
  tx: Tx,
  scope: StudentCourse,
  modules: Array<{ lessons: Array<Pick<Lesson, 'id' | 'type' | 'kind' | 'liveSessionId'>> }>,
) {
  const lessons = modules.flatMap(module => module.lessons);
  const liveLessons = lessons.filter(lesson => lesson.type === LessonType.LIVE && lesson.liveSessionId);
  const [rows, progress, attendance] = await Promise.all([
    tx.lessonCompletion.findMany({
      where: { ...scope, lessonId: { in: lessons.map(lesson => lesson.id) } },
      select: { lessonId: true },
    }),
    tx.progress.findUnique({
      where: { schoolId_studentId_courseId: scope },
      select: { pct: true, completedLessons: true, totalLessons: true, updatedAt: true },
    }),
    eligibleLiveAttendance(tx, scope, liveLessons.flatMap(lesson => lesson.liveSessionId ?? [])),
  ]);
  const attended = new Set(attendance.map(row => row.sessionId));
  return {
    completedLessonIds: rows.map(row => row.lessonId),
    progress: rows.length ? {
      pct: Math.round(rows.length / lessons.length * 100),
      completedLessons: rows.length,
      totalLessons: lessons.length,
      updatedAt: progress?.updatedAt ?? null,
    } : progress,
    completableLiveLessonIds: liveLessons.filter(lesson => attended.has(lesson.liveSessionId!)).map(lesson => lesson.id),
  };
}

function eligibleLiveAttendance(tx: Tx, scope: StudentCourse, sessionIds: string[]) {
  return tx.liveAttendanceInterval.findMany({
    where: {
      schoolId: scope.schoolId,
      userId: scope.studentId,
      sessionId: { in: sessionIds },
      session: { schoolId: scope.schoolId, courseId: scope.courseId, status: LiveSessionStatus.ENDED,
        attendance: { some: { schoolId: scope.schoolId, userId: scope.studentId, role: 'LEARNER', removedAt: null } } },
    },
    select: { sessionId: true },
    distinct: ['sessionId'],
  });
}

export async function completeContentLesson(lessonId: string, ctx: DbContext) {
  if (!ctx.userId || !ctx.schoolId || ctx.schoolRole !== MembershipRole.STUDENT) {
    throw forbidden('إكمال الدروس متاح للطالب فقط');
  }
  const { userId: studentId, schoolId } = ctx;
  return withDb(ctx, async tx => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: { include: { course: { select: { id: true, title: true, status: true } } } },
        _count: { select: { attachments: true } },
      },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    const course = lesson.module.course;
    if (course.status !== CourseStatus.PUBLISHED) throw forbidden('هذا الدرس غير متاح');
    await assertCourseContentAccess(tx, ctx, course.id);
    if (lesson.kind !== LessonKind.LESSON || lesson.activityKind) {
      throw badRequest('أكمل هذا العنصر بإرسال الإجابة أو التسليم');
    }
    const scope = { schoolId, studentId, courseId: course.id };
    const hasContent = Boolean(lesson.content?.trim() || lesson._count.attachments);
    if ((lesson.type === LessonType.TEXT && !hasContent) ||
        (lesson.type === LessonType.VIDEO && !hasContent && !lesson.videoKey) ||
        (lesson.type === LessonType.LIVE_RECORDING && !lesson.liveSessionId)) {
      throw badRequest('هذا الدرس لا يحتوي على مادة متاحة للإكمال');
    }
    if (lesson.type === LessonType.LIVE && !(lesson.liveSessionId &&
        (await eligibleLiveAttendance(tx, scope, [lesson.liveSessionId])).length)) {
      throw forbidden('يُسجّل الإكمال بعد انتهاء اللقاء والتحقق من حضورك');
    }
    const achievements = await markLessonComplete(tx, { ...scope, lessonId });
    return { lessonId, achievements };
  });
}

/** Shared by content, hand-ins, quiz and activity completion. */
export async function markLessonComplete(
  tx: Tx,
  input: StudentCourse & {
    lessonId: string;
    runId?: string;
    mode?: ExecutionMode;
    courseRunId?: string | null;
  },
) {
  const { schoolId, studentId, courseId } = input;
  // Different lessons may finish concurrently. Serialize the aggregate and milestone
  // writes per learner so the last transaction always sees all earlier completions.
  const lockKey = `lesson-completion:${schoolId}:${studentId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
  await tx.lessonCompletion.upsert({
    where: {
      schoolId_studentId_lessonId: {
        schoolId: input.schoolId,
        studentId: input.studentId,
        lessonId: input.lessonId,
      },
    },
    create: {
      schoolId: input.schoolId,
      studentId: input.studentId,
      courseId: input.courseId,
      lessonId: input.lessonId,
      sourceRunId: input.runId,
      courseRunId: input.courseRunId ?? null,
      mode: input.mode,
      completedAt: new Date(),
    },
    // The first completion timestamp is historical data and is never rewritten.
    update: {
      ...(input.runId ? { sourceRunId: input.runId } : {}),
      ...(input.courseRunId ? { courseRunId: input.courseRunId } : {}),
      ...(input.mode ? { mode: input.mode } : {}),
    },
  });

  const [totalLessons, completedLessons] = await Promise.all([
    tx.lesson.count({ where: { module: { courseId: input.courseId } } }),
    tx.lessonCompletion.count({
      where: {
        schoolId: input.schoolId,
        studentId: input.studentId,
        courseId: input.courseId,
        lesson: { module: { courseId: input.courseId } },
      },
    }),
  ]);
  await tx.progress.upsert({
    where: {
      schoolId_studentId_courseId: {
        schoolId: input.schoolId,
        studentId: input.studentId,
        courseId: input.courseId,
      },
    },
    create: {
      schoolId: input.schoolId,
      studentId: input.studentId,
      courseId: input.courseId,
      courseRunId: input.courseRunId ?? null,
      totalLessons,
      completedLessons,
      pct: totalLessons ? Math.round((completedLessons / totalLessons) * 100) : 0,
    },
    update: {
      ...(input.courseRunId ? { courseRunId: input.courseRunId } : {}),
      totalLessons,
      completedLessons,
      pct: totalLessons ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0,
    },
  });

  const scope = { schoolId, studentId };
  const milestones = await tx.lessonCompletion.findMany({
    where: scope,
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
    select: { completedAt: true },
    take: 10,
  });
  const earned = milestones.flatMap(({ completedAt }, i) => {
    const key = i === 0 ? 'FIRST_LESSON' : i === 9 ? 'TEN_LESSONS' : null;
    return key ? [{ ...scope, key, earnedAt: completedAt, courseTitle: null as string | null }] : [];
  });
  if (totalLessons > 0 && completedLessons === totalLessons) {
    const course = await tx.course.findUniqueOrThrow({ where: { id: courseId }, select: { title: true } });
    earned.push({ ...scope, key: `COURSE:${courseId}`, earnedAt: new Date(), courseTitle: course.title });
  }
  if (!earned.length) return [];
  return tx.studentAchievement.createManyAndReturn({
    data: earned,
    skipDuplicates: true,
    select: { key: true, earnedAt: true, courseTitle: true },
  });
}

type QuizQuestionResult = {
  question: {
    id: string;
    prompt: string;
    options: Prisma.JsonValue;
    correctIndex: number;
    points: number;
    activityKind: string | null;
    activityConfig: Prisma.JsonValue | null;
    answerSpec: Prisma.JsonValue | null;
  };
  answer: ActivityAnswer;
  answerIndex: number;
  correct: boolean;
  points: number;
  status: ActivityResultStatus;
  /** Public config and private spec are frozen in the run, never returned before grading. */
  config?: ActivityConfig;
  spec?: ActivityAnswerSpec;
};

type QuizReviewItem = {
  ordinal: number;
  prompt: string | null;
  correct: boolean;
  selectedAnswer: string | null;
  correctAnswer: string | null;
  /** Only used by the mobile UI to recolour legacy choice options after grading. */
  selectedIndex: number | null;
  correctIndex: number | null;
  pointsEarned: number;
  pointsPossible: number;
  status: ActivityResultStatus;
};

type StoredQuizRun = {
  id: string;
  mode: ExecutionMode;
  resultStatus: ActivityResultStatus;
  score: number;
  maxScore: number;
  scorePercent: number | null;
  startedAt: Date;
  completedAt: Date | null;
  definitionSnapshot: Prisma.JsonValue;
  answerSpecSnapshot: Prisma.JsonValue;
  answerSnapshot: Prisma.JsonValue | null;
  attempts: Array<{
    ordinal: number | null;
    answer: Prisma.JsonValue | null;
    answerIndex: number;
    isCorrect: boolean;
    pointsEarned: number | null;
    pointsPossible: number | null;
    resultStatus: ActivityResultStatus;
  }>;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asStringList(value: unknown): string[] {
  return asList(value).filter((item): item is string => typeof item === 'string');
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function joinLabels(values: Array<string | null>): string | null {
  const labels = values.filter((value): value is string => Boolean(value?.trim()));
  return labels.length ? labels.join('، ') : null;
}

function optionLabel(options: unknown, index: number | null): string | null {
  if (index == null || index < 0) return null;
  const labels = asStringList(options);
  return labels[index] ?? null;
}

/**
 * Builds the learner-facing review from the frozen spec only after grading.
 * The public lesson response never calls this, so correct answers stay private
 * until a submission has actually been recorded.
 */
function describeQuizAnswer(input: {
  options: unknown;
  config: unknown;
  spec: unknown;
  answer: unknown;
  answerIndex: number;
  /** Legacy choice questions keep the key on the question, not in an answer spec. */
  legacyCorrectIndex?: number;
}): Pick<QuizReviewItem, 'selectedAnswer' | 'correctAnswer' | 'selectedIndex' | 'correctIndex'> {
  const answer = asRecord(input.answer) ?? {};
  const spec = asRecord(input.spec);
  const config = asRecord(input.config);
  const kind =
    typeof spec?.kind === 'string' ? spec.kind
      : typeof config?.kind === 'string' ? config.kind
        : null;
  const selectedIndex = input.answerIndex >= 0 ? input.answerIndex : null;
  const options = spec?.options ?? config?.options ?? input.options;
  const correctIndex = asNumberOrNull(spec?.correctIndex) ?? input.legacyCorrectIndex ?? null;

  // Legacy choice questions and single-choice activities share the same shape.
  if (!kind || kind === 'SINGLE_CHOICE' || kind === 'POLL') {
    return {
      selectedAnswer: optionLabel(options, selectedIndex),
      correctAnswer:
        kind === 'POLL' ? null : optionLabel(options, correctIndex),
      selectedIndex,
      correctIndex: kind === 'POLL' ? null : correctIndex,
    };
  }

  if (kind === 'MULTIPLE_CHOICE') {
    const indexes = asList(answer.choiceIndexes).filter(
      (value): value is number => typeof value === 'number',
    );
    const correct = asList(spec?.correctIndexes).filter(
      (value): value is number => typeof value === 'number',
    );
    return {
      selectedAnswer: joinLabels(indexes.map((index) => optionLabel(options, index))),
      correctAnswer: joinLabels(correct.map((index) => optionLabel(options, index))),
      selectedIndex: null,
      correctIndex: null,
    };
  }

  if (kind === 'TRUE_FALSE') {
    const value = typeof answer.value === 'boolean' ? answer.value : null;
    const correct = typeof spec?.correctValue === 'boolean' ? spec.correctValue : null;
    return {
      selectedAnswer: value == null ? null : value ? 'صح' : 'خطأ',
      correctAnswer: correct == null ? null : correct ? 'صح' : 'خطأ',
      selectedIndex: null,
      correctIndex: null,
    };
  }

  if (kind === 'CROSSWORD') {
    const entries = Object.values(asRecord(spec?.entries) ?? {});
    const typed = Object.values(asRecord(answer.entries) ?? {});
    return {
      selectedAnswer: joinLabels(typed.map((entry) => optionLabel([entry], 0))),
      correctAnswer: joinLabels(
        entries.map((entry) => {
          const value = asRecord(entry)?.answer;
          return typeof value === 'string' ? value : null;
        }),
      ),
      selectedIndex: null,
      correctIndex: null,
    };
  }

  if (kind === 'WORD_SEARCH') {
    const words = asList(spec?.words).map((word) => {
      const item = asRecord(word);
      const value = item?.value ?? item?.label;
      return typeof value === 'string' ? value : null;
    });
    const paths = asList(answer.paths).length;
    return {
      selectedAnswer: paths ? `تم تحديد ${paths} مسار` : null,
      correctAnswer: joinLabels(words),
      selectedIndex: null,
      correctIndex: null,
    };
  }

  if (kind === 'MATCHING') {
    const pairs = asRecord(answer.pairs) ?? {};
    const correctPairs = asRecord(spec?.correctPairs) ?? {};
    return {
      selectedAnswer: joinLabels(
        Object.entries(pairs).map(([left, right]) =>
          typeof right === 'string' ? `${left} ← ${right}` : null,
        ),
      ),
      correctAnswer: joinLabels(
        Object.entries(correctPairs).map(([left, right]) =>
          typeof right === 'string' ? `${left} ← ${right}` : null,
        ),
      ),
      selectedIndex: null,
      correctIndex: null,
    };
  }

  if (kind === 'ORDERING') {
    const items = asStringList(config?.items);
    const selected = asList(answer.orderedIds)
      .filter((value): value is string => typeof value === 'string')
      .map((value) => items.find((item) => item === value) ?? value);
    const correct = asList(spec?.correctOrderIds)
      .filter((value): value is string => typeof value === 'string')
      .map((value) => items.find((item) => item === value) ?? value);
    return {
      selectedAnswer: joinLabels(selected),
      correctAnswer: joinLabels(correct),
      selectedIndex: null,
      correctIndex: null,
    };
  }

  if (kind === 'FILL_IN_THE_BLANKS') {
    const blanks = asList(spec?.blanks).map((blank) => asRecord(blank));
    const values = asRecord(answer.blanks) ?? {};
    const correct = blanks.map((blank) => asStringList(blank?.acceptedAnswers)[0] ?? null);
    const selected = blanks.map((blank) => {
      const id = blank?.id;
      const value = typeof id === 'string' ? values[id] : null;
      return typeof value === 'string' && value.trim() ? `${id}: ${value}` : null;
    });
    return {
      selectedAnswer: joinLabels(selected),
      correctAnswer: joinLabels(correct),
      selectedIndex: null,
      correctIndex: null,
    };
  }

  return {
    selectedAnswer: typeof answer.text === 'string' && answer.text.trim() ? answer.text : null,
    correctAnswer: typeof spec?.guidance === 'string' ? spec.guidance : null,
    selectedIndex: null,
    correctIndex: null,
  };
}

function storedQuizReview(run: StoredQuizRun): QuizReviewItem[] {
  const definition = asRecord(run.definitionSnapshot);
  const spec = asRecord(run.answerSpecSnapshot);
  const questions = asList(definition?.questions).map((item) => asRecord(item));
  const specQuestions = asList(spec?.questions).map((item) => asRecord(item));
  const answers = asRecord(run.answerSnapshot);
  const answerValues = asList(answers?.answers);

  return run.attempts.map((attempt, index) => {
    const question = questions[index] ?? {};
    const questionSpec = specQuestions[index] ?? {};
    const rawAnswer = answerValues[index] ?? attempt.answer;
    const answerIndex =
      typeof attempt.answerIndex === 'number' && attempt.answerIndex >= 0
        ? attempt.answerIndex
        : typeof rawAnswer === 'number'
          ? rawAnswer
          : -1;
    const description = describeQuizAnswer({
      options: question.options,
      config: question.config,
      spec: Object.keys(questionSpec).length ? questionSpec : question.answerSpec,
      answer: rawAnswer,
      answerIndex,
    });
    return {
      ordinal: attempt.ordinal ?? index,
      prompt: typeof question.prompt === 'string' ? question.prompt : null,
      correct: attempt.isCorrect,
      ...description,
      pointsEarned: attempt.pointsEarned ?? 0,
      pointsPossible:
        attempt.pointsPossible ?? asNumberOrNull(question.points) ?? 0,
      status: attempt.resultStatus,
    };
  });
}

function toQuizResult(run: StoredQuizRun, attemptNumber: number, achievements?: unknown[]) {
  return {
    ...(achievements?.length ? { achievements } : {}),
    runId: run.id,
    mode: run.mode,
    attemptNumber,
    totalQuestions: run.attempts.length,
    correctAnswers: run.attempts.filter((attempt) => attempt.isCorrect).length,
    totalPoints: run.maxScore,
    earnedPoints: run.score,
    scorePercent: run.scorePercent ?? 0,
    results: run.attempts.map((attempt) => attempt.isCorrect),
    questionResults: storedQuizReview(run),
    resultStatus: run.resultStatus,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
  };
}

function quizRunStatus(statuses: ActivityResultStatus[]): ActivityResultStatus {
  if (statuses.includes(ActivityResultStatus.PENDING)) return ActivityResultStatus.PENDING;
  if (statuses.includes(ActivityResultStatus.GRADED)) return ActivityResultStatus.GRADED;
  if (statuses.includes(ActivityResultStatus.POLL)) return ActivityResultStatus.POLL;
  return ActivityResultStatus.UNANSWERED;
}

/**
 * Grades a lesson quiz on the server and persists one immutable AttemptRun plus
 * one Attempt per question. Legacy choice questions and reusable activity
 * questions share the same snapshot, reporting and idempotency contract.
 */
export async function submitQuiz(lessonId: string, input: SubmitQuizInput, ctx: DbContext) {
  if (!ctx.userId || !ctx.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  const mode = input.mode ?? ExecutionMode.PRACTICE;
  if (mode === ExecutionMode.LIVE) {
    throw badRequest('تنفيذ نشاط الللايف يتم من جلسة البث المباشر');
  }
  const schoolId = ctx.schoolId;
  const studentId = ctx.userId;
  const idempotencyKey = input.idempotencyKey?.trim() || randomUUID();
  const contextKey = activityContextKey({ lessonId, mode });

  return withDb(ctx, async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: { include: { course: { select: { id: true, status: true } } } },
        questions: { orderBy: { order: 'asc' } },
      },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    if (!ctx.isPlatform && lesson.module.course.status !== CourseStatus.PUBLISHED) {
      throw forbidden('هذا الدرس غير متاح');
    }
    await assertCourseContentAccess(tx, ctx, lesson.module.course.id);
    if (input.answers.length !== lesson.questions.length) {
      throw badRequest('عدد الإجابات لا يطابق عدد الأسئلة');
    }

    const existing = await tx.attemptRun.findUnique({
      where: {
        schoolId_studentId_contextKey_idempotencyKey: { schoolId, studentId, contextKey, idempotencyKey },
      },
      include: { attempts: { orderBy: { ordinal: 'asc' } } },
    });
    if (existing) {
      // Idempotent replays return the original attempt number, not a new count.
      const attemptNumber = await tx.attemptRun.count({
        where: {
          schoolId,
          studentId,
          contextKey,
          completedAt: { lte: existing.completedAt ?? new Date(0) },
        },
      });
      return toQuizResult(existing, attemptNumber);
    }

    const attemptNumber = await tx.attemptRun.count({ where: { schoolId, studentId, contextKey } }) + 1;

    // Run attribution comes from the frozen run membership, never from an
    // unchecked client id, so historical results stay tenant- and run-scoped.
    let courseRunId: string | null = null;
    if (input.courseRunId) {
      const membership = await tx.courseRunMember.findFirst({
        where: {
          courseRunId: input.courseRunId,
          schoolId,
          studentId,
          courseRun: { courseId: lesson.module.course.id },
        },
        select: { id: true },
      });
      if (!membership) throw forbidden('المجموعة التدريبية غير متاحة لهذا الطالب');
      courseRunId = input.courseRunId;
    }

    const results: QuizQuestionResult[] = lesson.questions.map((question, index) => {
      const raw = input.answers[index];
      if (!question.activityKind) {
        if (typeof raw !== 'number') {
          throw badRequest('نوع الإجابة لا يطابق نوع السؤال');
        }
        const options = Array.isArray(question.options) ? question.options : [];
        if (raw !== -1 && (raw < -1 || raw >= options.length)) {
          throw badRequest('رقم الإجابة خارج نطاق الخيارات');
        }
        const answer: ActivityAnswer = {
          kind: 'SINGLE_CHOICE',
          choiceIndex: raw < 0 ? null : raw,
        };
        return {
          question,
          answer,
          answerIndex: raw,
          correct: raw >= 0 && raw === question.correctIndex,
          points: raw >= 0 && raw === question.correctIndex ? question.points : 0,
          status: raw < 0 ? ActivityResultStatus.UNANSWERED : ActivityResultStatus.GRADED,
        };
      }

      if (!question.activityConfig || !question.answerSpec) {
        throw badRequest('لم يُعرّف هذا السؤال بعد');
      }
      const config = activityConfigSchema.parse(question.activityConfig);
      const spec = activityAnswerSpecSchema.parse(question.answerSpec);
      assertConfigSpecMatch(config, spec);
      let answer: ActivityAnswer;
      if (typeof raw === 'number') {
        // Old clients still send a numeric choice for single-choice items.
        if (config.kind !== 'SINGLE_CHOICE') {
          throw badRequest('نوع الإجابة لا يطابق نوع السؤال');
        }
        if (raw !== -1 && (raw < -1 || raw >= config.options.length)) {
          throw badRequest('رقم الإجابة خارج نطاق الخيارات');
        }
        answer = { kind: 'SINGLE_CHOICE', choiceIndex: raw < 0 ? null : raw };
      } else {
        answer = raw;
      }
      if (answer.kind !== config.kind) {
        throw badRequest('نوع الإجابة لا يطابق نوع السؤال');
      }
      let grade;
      try {
        grade = gradeActivity(config, spec, answer, question.points);
      } catch (error) {
        if (
          error instanceof AnswerKindMismatchError ||
          error instanceof InvalidActivityAnswerError
        ) {
          throw badRequest('قيمة إجابة غير صالحة');
        }
        throw error;
      }
      return {
        question,
        answer,
        answerIndex:
          answer.kind === 'SINGLE_CHOICE' ? (answer.choiceIndex ?? -1) : -1,
        correct: grade.items.length > 0 && grade.items.every((item) => item.correct),
        points: grade.score,
        status: grade.status,
        config,
        spec,
      };
    });

    const definitionSnapshot = {
      schemaVersion: 1,
      lessonId,
      title: lesson.title,
      kind: 'QUIZ_LESSON',
      questions: results.map((result, index) => ({
        id: result.question.id,
        order: index,
        prompt: result.question.prompt,
        points: result.question.points,
        kind: result.config?.kind ?? 'SINGLE_CHOICE',
        ...(result.config
          ? { config: result.config }
          : { options: Array.isArray(result.question.options) ? result.question.options : [] }),
        skillCodes: result.config?.skillCodes ?? [],
      })),
    } as unknown as Prisma.InputJsonValue;
    const answerSpecSnapshot = {
      schemaVersion: 1,
      questions: results.map((result) => ({
        id: result.question.id,
        points: result.question.points,
        ...(result.spec
          ? { ...result.spec }
          : { kind: 'SINGLE_CHOICE', correctIndex: result.question.correctIndex }),
      })),
    } as unknown as Prisma.InputJsonValue;

    const totalPoints = results.reduce((sum, result) => sum + result.question.points, 0);
    const earnedPoints = results.reduce((sum, result) => sum + result.points, 0);
    const questionResults: QuizReviewItem[] = results.map((result, ordinal) => {
      const description = describeQuizAnswer({
        options: result.question.options,
        config: result.config,
        spec: result.spec,
        answer: result.answer,
        answerIndex: result.answerIndex,
        legacyCorrectIndex: result.question.correctIndex,
      });
      return {
        ordinal,
        prompt: result.question.prompt,
        correct: result.correct,
        ...description,
        pointsEarned: result.points,
        pointsPossible: result.question.points,
        status: result.status,
      };
    });
    const resultStatus = quizRunStatus(results.map((result) => result.status));
    const completedAt = new Date();
    const startedAt = input.startedAt ? new Date(input.startedAt) : completedAt;

    const run = await tx.attemptRun.create({
      data: {
        schoolId,
        studentId,
        courseId: lesson.module.course.id,
        lessonId,
        mode,
        courseRunId,
        contextKey,
        idempotencyKey,
        definitionSnapshot,
        answerSpecSnapshot,
        answerSnapshot: { answers: input.answers } as unknown as Prisma.InputJsonValue,
        score: earnedPoints,
        maxScore: totalPoints,
        scorePercent: totalPoints === 0 ? 100 : Math.round((earnedPoints / totalPoints) * 100),
        resultStatus,
        startedAt,
        completedAt,
      },
      select: { id: true },
    });

    await tx.attempt.createMany({
      data: results.map((result, ordinal) => ({
        schoolId,
        studentId,
        lessonId,
        questionId: result.question.id,
        runId: run.id,
        ordinal,
        answer: result.answer as unknown as Prisma.InputJsonValue,
        answerIndex: result.answerIndex,
        isCorrect: result.correct,
        score: result.points,
        pointsEarned: result.points,
        pointsPossible: result.question.points,
        resultStatus: result.status,
      })),
    });

    const achievements = await markLessonComplete(tx, {
      schoolId,
      studentId,
      courseId: lesson.module.course.id,
      lessonId,
      runId: run.id,
      mode,
    });

    return {
      ...(achievements.length ? { achievements } : {}),
      runId: run.id,
      mode,
      attemptNumber,
      totalQuestions: results.length,
      correctAnswers: results.filter((result) => result.correct).length,
      totalPoints,
      earnedPoints,
      scorePercent: totalPoints === 0 ? 100 : Math.round((earnedPoints / totalPoints) * 100),
      results: results.map((result) => result.correct),
      questionResults,
      resultStatus,
      startedAt,
      completedAt,
    };
  });
}

/**
 * Reopens the learner's latest submitted quiz attempt. The review answers are
 * safe here because an AttemptRun only exists after a submission was graded.
 */
export async function getLatestQuizResult(lessonId: string, ctx: DbContext) {
  if (!ctx.userId || !ctx.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  const schoolId = ctx.schoolId;
  const studentId = ctx.userId;
  const mode = ExecutionMode.PRACTICE;
  const contextKey = activityContextKey({ lessonId, mode });

  return withDb(ctx, async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { include: { course: { select: { id: true, status: true } } } } },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    if (!ctx.isPlatform && lesson.module.course.status !== CourseStatus.PUBLISHED) {
      throw forbidden('هذا الدرس غير متاح');
    }
    await assertCourseContentAccess(tx, ctx, lesson.module.course.id);

    const scope = { schoolId, studentId, lessonId, contextKey };
    const runs = await tx.attemptRun.findMany({
      where: scope,
      orderBy: [{ startedAt: 'desc' }, { completedAt: 'desc' }, { id: 'desc' }],
      include: { attempts: { orderBy: { ordinal: 'asc' } } },
      take: 1,
    });
    const run = runs[0];
    if (!run) {
      if (lesson.kind !== LessonKind.QUIZ) throw badRequest('هذا العنصر ليس اختباراً');
      return null;
    }

    // Legacy lessons could accept quiz submissions without an explicit QUIZ kind.
    // A stored run in this learner's scope is the source of truth for reopening its review.
    const ordered = await tx.attemptRun.findMany({
      where: scope,
      orderBy: [{ startedAt: 'asc' }, { completedAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const attemptNumber = Math.max(1, ordered.findIndex((item) => item.id === run.id) + 1);
    return toQuizResult(run, attemptNumber);
  });
}

async function assertCategoriesExist(tx: Tx, categoryIds: string[]): Promise<string[]> {
  const uniqueIds = [...new Set(categoryIds)];
  const count = await tx.courseCategory.count({ where: { id: { in: uniqueIds } } });
  if (count !== uniqueIds.length) throw badRequest('بعض التصنيفات المختارة غير موجودة');
  return uniqueIds;
}

async function replaceCourseCategories(tx: Tx, courseId: string, categoryIds?: string[]) {
  if (!categoryIds) return;
  const uniqueIds = await assertCategoriesExist(tx, categoryIds);
  await tx.courseCategoryLink.deleteMany({ where: { courseId } });
  if (uniqueIds.length > 0) {
    await tx.courseCategoryLink.createMany({
      data: uniqueIds.map((categoryId) => ({ courseId, categoryId })),
    });
  }
}

async function savedCourse(tx: Tx, courseId: string) {
  const course = await tx.course.findUnique({
    where: { id: courseId },
    include: categoryInclude,
  });
  if (!course) throw notFound('الدورة غير موجودة');
  return toCatalogCourse(course, await activeSeatTotals(tx, courseId));
}

/** Enabling direct purchase requires a price and an access period. */
function assertDirectPricing(input: {
  directPurchaseEnabled?: boolean;
  directPriceHalalas?: number | null;
  directPeriodMonths?: number | null;
}) {
  if (input.directPurchaseEnabled && (input.directPriceHalalas == null || input.directPeriodMonths == null)) {
    throw badRequest('فعّل البيع المباشر بتحديد السعر والمدة');
  }
}

export function createCourse(
  input: CreateCourseInput,
  actorId: string,
  cover: CourseCoverInput,
) {
  return withSystem(async (tx) => {
    if (!cover?.key) throw badRequest('ارفع غلاف الدورة أولاً');
    assertDirectPricing(input);
    const course = await tx.course.create({
      data: {
        title: input.title,
        description: input.description,
        targetAudience: input.targetAudience,
        lengthLabel: input.lengthLabel,
        coverKey: cover.key,
        coverType: cover.type,
        status: input.status,
        createdById: actorId,
        directPurchaseEnabled: input.directPurchaseEnabled,
        directPriceHalalas: input.directPriceHalalas ?? null,
        directPeriodMonths: input.directPeriodMonths ?? null,
      },
    });
    await assignCourseSlug(tx, course.id, input.title);
    await replaceCourseCategories(tx, course.id, input.categoryIds);
    await writeAudit(tx, {
      actorId,
      action: 'COURSE_CREATED',
      targetType: 'Course',
      targetId: course.id,
      metadata: { title: course.title },
    });
    return savedCourse(tx, course.id);
  });
}

export async function updateCourse(courseId: string, input: UpdateCourseInput) {
  return withSystem(async (tx) => {
    const existing = await tx.course.findUnique({ where: { id: courseId } });
    if (!existing) throw notFound('الدورة غير موجودة');
    // Partial updates may enable purchase while relying on stored pricing.
    if (input.directPurchaseEnabled) {
      assertDirectPricing({
        directPurchaseEnabled: true,
        directPriceHalalas: input.directPriceHalalas ?? existing.directPriceHalalas,
        directPeriodMonths: input.directPeriodMonths ?? existing.directPeriodMonths,
      });
    }
    const { categoryIds, ...data } = input;
    await tx.course.update({ where: { id: courseId }, data });
    if (!existing.slug || (input.title && input.title !== existing.title)) {
      await assignCourseSlug(tx, courseId, input.title ?? existing.title);
    }
    await replaceCourseCategories(tx, courseId, categoryIds);
    return savedCourse(tx, courseId);
  });
}

export function setCourseCover(courseId: string, cover: CourseCoverInput, actorId: string) {
  return withSystem(async (tx) => {
    if (!cover?.key) throw badRequest('ارفع غلاف الدورة أولاً');
    const existing = await tx.course.findUnique({ where: { id: courseId } });
    if (!existing) throw notFound('الدورة غير موجودة');
    await tx.course.update({
      where: { id: courseId },
      data: { coverKey: cover.key, coverType: cover.type, coverUrl: null },
    });
    await writeAudit(tx, {
      actorId,
      action: 'COURSE_COVER_UPDATED',
      targetType: 'Course',
      targetId: courseId,
      metadata: { title: existing.title },
    });
    const result = await savedCourse(tx, courseId);
    await removeStoredCover(existing.coverKey);
    return result;
  });
}

export function listCategories() {
  return withSystem((tx) =>
    tx.courseCategory.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    }),
  );
}

export function createCategory(input: CreateCategoryInput, actorId: string) {
  return withSystem(async (tx) => {
    const existing = await tx.courseCategory.findUnique({ where: { name: input.name } });
    if (existing) return existing;
    const category = await tx.courseCategory.create({ data: { name: input.name } });
    await writeAudit(tx, {
      actorId,
      action: 'COURSE_CATEGORY_CREATED',
      targetType: 'CourseCategory',
      targetId: category.id,
      metadata: { name: category.name },
    });
    return category;
  });
}

export function createModule(courseId: string, input: CreateModuleInput) {
  return withSystem(async (tx) => {
    const course = await tx.course.findUnique({ where: { id: courseId } });
    if (!course) throw notFound('الدورة غير موجودة');
    return tx.module.create({
      data: { courseId, title: input.title, order: input.order },
    });
  });
}

function assertVideoFieldsAllowed(
  lesson: Pick<Lesson, 'kind' | 'type'>,
  input: { videoKey?: unknown; durationSeconds?: unknown },
) {
  if (input.videoKey === undefined && input.durationSeconds === undefined) return;
  if (
    lesson.kind !== LessonKind.LESSON ||
    lesson.type === LessonType.TEXT ||
    lesson.type === LessonType.LIVE
  ) {
    throw badRequest('هذا العنصر لا يقبل حقول الفيديو');
  }
}

function assertPublicPreviewAllowed(
  lesson: Pick<Lesson, 'kind' | 'type'>,
  content: string | null,
  videoKey: string | null,
) {
  if (lesson.kind !== LessonKind.LESSON || (lesson.type !== LessonType.TEXT && lesson.type !== LessonType.VIDEO)) {
    throw badRequest('المعاينة المجانية متاحة للدروس النصية والفيديو فقط');
  }
  if (lesson.type === LessonType.VIDEO ? !resolvePublicLessonVideoUrl(videoKey) : !content) {
    throw badRequest('أضف محتوى الدرس قبل إتاحة المعاينة المجانية');
  }
}

/** Assignment-only fields never leak onto lessons, activities, videos or recordings. */
function assertAssignmentFieldsAllowed(
  lesson: Pick<Lesson, 'kind'>,
  input: { instructions?: unknown; dueAt?: unknown; submissionType?: unknown },
  isCreate: boolean,
) {
  if (lesson.kind === LessonKind.ASSIGNMENT) return;
  if (input.instructions !== undefined || input.dueAt !== undefined) {
    throw badRequest('حقول التسليم مسموحة للمهام فقط');
  }
  // createLessonSchema supplies the default BOTH for every new item; only an
  // explicit update is a caller-provided attempt to attach submission settings.
  if (!isCreate && input.submissionType !== undefined) {
    throw badRequest('حقول التسليم مسموحة للمهام فقط');
  }
}

export function createLesson(moduleId: string, input: CreateLessonInput) {
  return withSystem(async (tx) => {
    const module = await tx.module.findUnique({ where: { id: moduleId } });
    if (!module) throw notFound('الوحدة غير موجودة');
    assertVideoFieldsAllowed({ kind: input.kind, type: input.type }, input);
    assertAssignmentFieldsAllowed({ kind: input.kind }, input, true);
    const content = sanitizeLessonContent(input.content);
    if (input.publicPreview) assertPublicPreviewAllowed(input, content, input.videoKey ?? null);
    const lesson = await tx.lesson.create({
      data: {
        moduleId,
        title: input.title,
        content,
        order: input.order,
        type: input.type,
        kind: input.kind,
        assessmentPhase: input.assessmentPhase,
        videoKey: input.videoKey,
        publicPreview: input.publicPreview,
        durationSeconds: input.durationSeconds,
        instructions: sanitizeLessonContent(input.instructions),
        dueAt: input.dueAt,
        submissionType: input.submissionType,
        maxPoints: input.maxPoints,
        timeLimitMinutes: input.timeLimitMinutes,
      },
    });
    return toPublicLesson(lesson);
  });
}

/** Creates a scheduled live session and its course lesson in one atomic transaction. */
export async function createLiveLesson(
  moduleId: string,
  input: CreateLessonInput,
  auth: AuthContext,
) {
  const { lesson, session } = await withSystem(async (tx: Tx) => {
    const module = await tx.module.findUnique({
      where: { id: moduleId },
      select: { courseId: true },
    });
    if (!module) throw notFound('الوحدة غير موجودة');
    if (!input.live) throw badRequest('بيانات الجلسة المباشرة مطلوبة');
    assertVideoFieldsAllowed({ kind: input.kind, type: input.type }, input);
    assertAssignmentFieldsAllowed({ kind: input.kind }, input, true);

    const session = await createSessionInTx(
      tx,
      { ...input.live, courseId: module.courseId },
      auth,
    );
    const lesson = await tx.lesson.create({
      data: {
        moduleId,
        title: input.title,
        content: sanitizeLessonContent(input.content),
        order: input.order,
        type: LessonType.LIVE,
        kind: input.kind,
        assessmentPhase: input.assessmentPhase,
        liveSessionId: session.id,
        instructions: sanitizeLessonContent(input.instructions),
      },
    });
    return { lesson: toPublicLesson(lesson), session };
  });
  await notifyLiveSessionCreated(session).catch(() => undefined);
  return lesson;
}

export function updateLesson(lessonId: string, input: UpdateLessonInput) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, kind: true, type: true, content: true, videoKey: true, publicPreview: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    assertVideoFieldsAllowed(lesson, input);
    assertAssignmentFieldsAllowed(lesson, input, false);
    const { content, instructions, ...rest } = input;
    const sanitized = content === undefined ? lesson.content : sanitizeLessonContent(content);
    if (input.publicPreview ?? lesson.publicPreview) {
      assertPublicPreviewAllowed(lesson, sanitized, input.videoKey ?? lesson.videoKey);
    }
    const updated = await tx.lesson.update({
      where: { id: lessonId },
      data: {
        ...rest,
        ...(content === undefined ? {} : { content: sanitized }),
        ...(instructions === undefined ? {} : { instructions: sanitizeLessonContent(instructions) }),
      },
    });
    return toPublicLesson(updated);
  });
}

/** Questions and quiz attempts cascade with the lesson through foreign keys. */
export function deleteLesson(lessonId: string) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({ where: { id: lessonId }, select: { id: true } });
    if (!lesson) throw notFound('الدرس غير موجود');
    await tx.lesson.delete({ where: { id: lessonId } });
    return { id: lessonId };
  });
}

/** Validated before multer writes a file so missing lessons cannot leave orphaned media. */
export async function requireLessonForVideo(lessonId: string) {
  await withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, kind: true, type: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    assertVideoFieldsAllowed(lesson, { videoKey: 'checked' });
  });
}

/** Attaches the storage key returned by the local video upload endpoint. */
export function setLessonVideo(lessonId: string, videoKey: string) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({
      where: { id: lessonId },
      select: { id: true, kind: true, type: true },
    });
    if (!lesson) throw notFound('الدرس غير موجود');
    assertVideoFieldsAllowed(lesson, { videoKey });
    const updated = await tx.lesson.update({ where: { id: lessonId }, data: { videoKey } });
    return toPublicLesson(updated);
  });
}

/** Admin-only authoring read: the builder needs the private key to reopen a question. */
export function getQuestionDefinition(questionId: string) {
  return withSystem(async (tx) => {
    const question = await tx.question.findUnique({
      where: { id: questionId },
      select: { activityKind: true, activityConfig: true, answerSpec: true },
    });
    if (!question?.activityKind || !question.activityConfig || !question.answerSpec) {
      throw notFound('لم يُعرّف هذا السؤال كنشاط');
    }
    return {
      config: question.activityConfig as unknown as ActivityConfig,
      answerSpec: question.answerSpec as unknown as ActivityAnswerSpec,
    };
  });
}

/** Private answer specs and internal authorization joins never leave question CRUD. */
function publicQuestion<T extends { answerSpec?: unknown; lesson?: unknown }>(
  question: T,
): Omit<T, 'answerSpec' | 'lesson'> {
  const { answerSpec: _answerSpec, lesson: _lesson, ...safe } = question;
  return safe;
}

export function createQuestion(lessonId: string, input: CreateQuestionInput) {
  return withSystem(async (tx) => {
    const lesson = await tx.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) throw notFound('الدرس غير موجود');
    const hasActivity = input.activityKind !== undefined;
    if (hasActivity && lesson.kind !== LessonKind.QUIZ) {
      throw badRequest('أنشطة الأسئلة متاحة لعناصر الاختبار فقط');
    }
    const question = await tx.question.create({
      data: {
        lessonId,
        prompt: input.prompt,
        // Legacy choice columns stay valid for activity rows but hold no answer key.
        options: hasActivity ? [] : (input.options ?? []),
        correctIndex: hasActivity ? -1 : (input.correctIndex ?? -1),
        activityKind: input.activityKind,
        activityConfig: input.activityConfig as unknown as Prisma.InputJsonValue | undefined,
        answerSpec: input.answerSpec as unknown as Prisma.InputJsonValue | undefined,
        points: input.points,
        order: input.order,
      },
    });
    return publicQuestion(question);
  });
}

export function updateQuestion(questionId: string, input: UpdateQuestionInput) {
  return withSystem(async (tx) => {
    const question = await tx.question.findUnique({
      where: { id: questionId },
      select: {
        id: true,
        activityKind: true,
        activityConfig: true,
        answerSpec: true,
        lesson: { select: { kind: true } },
      },
    });
    if (!question) throw notFound('السؤال غير موجود');
    const hasActivityPatch = input.activityKind !== undefined;
    const existingActivity = Boolean(question.activityKind && question.activityConfig && question.answerSpec);
    if (hasActivityPatch && question.lesson.kind !== LessonKind.QUIZ) {
      throw badRequest('أنشطة الأسئلة متاحة لعناصر الاختبار فقط');
    }
    if (!hasActivityPatch && existingActivity && (input.options !== undefined || input.correctIndex !== undefined)) {
      throw badRequest('سؤال النشاط لا يقبل الخيارات القديمة');
    }
    const updated = await tx.question.update({
      where: { id: questionId },
      data: hasActivityPatch
        ? {
            prompt: input.prompt,
            options: [],
            correctIndex: -1,
            activityKind: input.activityKind,
            activityConfig: input.activityConfig as unknown as Prisma.InputJsonValue | undefined,
            answerSpec: input.answerSpec as unknown as Prisma.InputJsonValue | undefined,
            points: input.points,
            order: input.order,
          }
        : {
            prompt: input.prompt,
            options: input.options as unknown as Prisma.InputJsonValue | undefined,
            correctIndex: input.correctIndex,
            points: input.points,
            order: input.order,
          },
    });
    return publicQuestion(updated);
  });
}

/** Attempts cascade with the question through the foreign key. */
export function deleteQuestion(questionId: string) {
  return withSystem(async (tx) => {
    const question = await tx.question.findUnique({
      where: { id: questionId },
      select: { id: true },
    });
    if (!question) throw notFound('السؤال غير موجود');
    await tx.question.delete({ where: { id: questionId } });
    return { id: questionId };
  });
}

function assertCompleteOrder(existingIds: string[], orderedIds: string[]) {
  const existing = new Set(existingIds);
  const seen = new Set<string>();
  for (const id of orderedIds) {
    if (!existing.has(id) || seen.has(id)) throw badRequest('قائمة الترتيب غير صحيحة');
    seen.add(id);
  }
  if (seen.size !== existing.size) throw badRequest('قائمة الترتيب غير صحيحة');
}

/** Persists a full module order for a course. The list must contain every module exactly once. */
export function reorderModules(courseId: string, orderedIds: string[]) {
  return withSystem(async (tx) => {
    const course = await tx.course.findUnique({ where: { id: courseId }, select: { id: true } });
    if (!course) throw notFound('الدورة غير موجودة');
    const modules = await tx.module.findMany({ where: { courseId }, select: { id: true } });
    assertCompleteOrder(
      modules.map((module) => module.id),
      orderedIds,
    );
    await Promise.all(
      orderedIds.map((id, index) => tx.module.update({ where: { id }, data: { order: index } })),
    );
    return tx.module.findMany({
      where: { courseId },
      orderBy: { order: 'asc' },
      select: { id: true, order: true },
    });
  });
}

/** Persists a full lesson order inside one module. The list must contain every lesson exactly once. */
export function reorderLessons(moduleId: string, orderedIds: string[]) {
  return withSystem(async (tx) => {
    const module = await tx.module.findUnique({ where: { id: moduleId }, select: { id: true } });
    if (!module) throw notFound('الوحدة غير موجودة');
    const lessons = await tx.lesson.findMany({ where: { moduleId }, select: { id: true } });
    assertCompleteOrder(
      lessons.map((lesson) => lesson.id),
      orderedIds,
    );
    await Promise.all(
      orderedIds.map((id, index) => tx.lesson.update({ where: { id }, data: { order: index } })),
    );
    return tx.lesson.findMany({
      where: { moduleId },
      orderBy: { order: 'asc' },
      select: { id: true, order: true },
    });
  });
}
