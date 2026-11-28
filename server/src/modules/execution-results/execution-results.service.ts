import {
  ActivityResultStatus,
  AssessmentPhase,
  GlobalRole,
  MembershipRole,
  Prisma,
} from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { forbidden } from '../../utils/http-error.js';
import { paginate, pageSkipTake, type Paginated } from '../../utils/pagination.js';
import { hasPlatformPermission } from '../../utils/permissions.js';
import type {
  ExecutionResultsQuery,
  PrePostQuery,
} from './execution-results.schemas.js';

const resultSelect = Prisma.validator<Prisma.AttemptRunSelect>()({
  id: true,
  schoolId: true,
  studentId: true,
  courseId: true,
  lessonId: true,
  courseRunId: true,
  mode: true,
  participantMode: true,
  groupContext: true,
  definitionSnapshot: true,
  score: true,
  maxScore: true,
  scorePercent: true,
  resultStatus: true,
  startedAt: true,
  completedAt: true,
  school: { select: { name: true } },
  student: { select: { name: true } },
  course: { select: { title: true } },
  lesson: { select: { title: true, assessmentPhase: true } },
  courseRun: { select: { name: true, period: true } },
});

type ResultRow = Prisma.AttemptRunGetPayload<{ select: typeof resultSelect }>;
type SnapshotMeta = { title: string | null; kind: string | null; questionCount: number | null };

export type ExecutionResultDto = {
  id: string;
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
  lessonId: string | null;
  lessonTitle: string | null;
  assessmentPhase: AssessmentPhase | null;
  courseRunId: string | null;
  runName: string | null;
  period: string | null;
  mode: ResultRow['mode'];
  participantMode: ResultRow['participantMode'];
  groupKey: string | null;
  /** Metadata derived from the frozen definition; private answer specs are never read. */
  snapshot: SnapshotMeta;
  score: number;
  maxScore: number;
  scorePercent: number | null;
  resultStatus: ResultRow['resultStatus'];
  startedAt: string;
  completedAt: string | null;
};

export type PhaseResultDto = {
  attemptRunId: string;
  lessonId: string | null;
  lessonTitle: string | null;
  snapshotTitle: string | null;
  score: number;
  maxScore: number;
  scorePercent: number | null;
  completedAt: string;
};

export type PrePostComparisonDto = {
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
  courseRunId: string | null;
  runName: string | null;
  period: string | null;
  pre: PhaseResultDto;
  post: PhaseResultDto;
  scoreDelta: number;
  percentDelta: number | null;
};

/**
 * Static role check only: platform management staff may query any tenant;
 * school admins are pinned to their own school. Students and teachers without
 * school management rights have no historical-results surface.
 */
function scopedSchoolId(auth: AuthContext, requested?: string): string | null {
  if (
    auth.globalRole === GlobalRole.PLATFORM_OWNER ||
    hasPlatformPermission(auth, 'SCHOOL_MANAGE')
  ) {
    return requested ?? null;
  }
  if (auth.schoolRole === MembershipRole.SCHOOL_ADMIN && auth.schoolId) {
    if (requested && requested !== auth.schoolId) {
      throw forbidden('لا توجد صلاحية على هذه المدرسة');
    }
    return auth.schoolId;
  }
  throw forbidden('هذا الإجراء لأدمن المدرسة أو مديري المنصة فقط');
}

type Filters = ExecutionResultsQuery | PrePostQuery;

async function buildWhere(
  tx: Tx,
  auth: AuthContext,
  query: Filters,
): Promise<Prisma.AttemptRunWhereInput> {
  const conditions: Prisma.AttemptRunWhereInput[] = [];
  const schoolId = scopedSchoolId(auth, query.schoolId);
  if (schoolId) conditions.push({ schoolId });
  if (query.courseRunId) conditions.push({ courseRunId: query.courseRunId });
  if (query.courseId) conditions.push({ courseId: query.courseId });
  if (query.studentId) conditions.push({ studentId: query.studentId });
  if (query.classGroupId) {
    // Provenance belongs to the attempt owner, not to the run as a whole.
    // A run may mix class-derived and directly added students, so resolving
    // the matching (run, student) pairs keeps class reports from leaking
    // attempts by classmates from other classes or by direct members.
    const members = await tx.courseRunMember.findMany({
      where: {
        sourceClassGroupId: query.classGroupId,
        ...(schoolId ? { schoolId } : {}),
        ...(query.courseRunId ? { courseRunId: query.courseRunId } : {}),
        ...(query.studentId ? { studentId: query.studentId } : {}),
      },
      select: { courseRunId: true, studentId: true },
    });
    if (members.length === 0) {
      // No frozen member came from this class, so no attempt can match.
      conditions.push({ id: { in: [] } });
    } else {
      conditions.push({
        OR: members.map((member) => ({
          courseRunId: member.courseRunId,
          studentId: member.studentId,
        })),
      });
    }
  }
  if (query.period) conditions.push({ courseRun: { period: query.period } });
  if ('phase' in query && query.phase) {
    conditions.push({ lesson: { assessmentPhase: query.phase } });
  }
  if ('mode' in query && query.mode) conditions.push({ mode: query.mode });
  if ('resultStatus' in query && query.resultStatus) {
    conditions.push({ resultStatus: query.resultStatus });
  }
  if (query.from || query.to) {
    conditions.push({
      completedAt: {
        ...(query.from ? { gte: query.from } : {}),
        ...(query.to ? { lte: query.to } : {}),
      },
    });
  }
  return { AND: conditions };
}

function snapshotMeta(value: Prisma.JsonValue): SnapshotMeta {
  const empty: SnapshotMeta = { title: null, kind: null, questionCount: null };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty;
  const object = value as Record<string, unknown>;
  return {
    title: typeof object.title === 'string' ? object.title : null,
    kind: typeof object.kind === 'string' ? object.kind : null,
    questionCount: Array.isArray(object.questions) ? object.questions.length : null,
  };
}

function groupKey(value: Prisma.JsonValue | null): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const key = (value as Record<string, unknown>).groupKey;
  return typeof key === 'string' ? key : null;
}

function toDto(row: ResultRow): ExecutionResultDto {
  return {
    id: row.id,
    schoolId: row.schoolId,
    schoolName: row.school.name,
    studentId: row.studentId,
    studentName: row.student.name,
    courseId: row.courseId,
    courseTitle: row.course.title,
    lessonId: row.lessonId,
    lessonTitle: row.lesson?.title ?? null,
    assessmentPhase: row.lesson?.assessmentPhase ?? null,
    courseRunId: row.courseRunId,
    runName: row.courseRun?.name ?? null,
    period: row.courseRun?.period ?? null,
    mode: row.mode,
    participantMode: row.participantMode,
    groupKey: groupKey(row.groupContext),
    snapshot: snapshotMeta(row.definitionSnapshot),
    score: row.score,
    maxScore: row.maxScore,
    scorePercent: row.scorePercent,
    resultStatus: row.resultStatus,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

/** Flat, stable DTO: one row per frozen AttemptRun, ready for CSV/export clients. */
export async function listExecutionResults(
  query: ExecutionResultsQuery,
  auth: AuthContext,
): Promise<Paginated<ExecutionResultDto>> {
  return withSystem(async (tx) => {
    const where = await buildWhere(tx, auth, query);
    const [rows, total] = await Promise.all([
      tx.attemptRun.findMany({
        where,
        select: resultSelect,
        orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
        ...pageSkipTake(query),
      }),
      tx.attemptRun.count({ where }),
    ]);
    return paginate(rows.map(toDto), total, query);
  });
}

function toPhaseDto(row: ResultRow): PhaseResultDto {
  return {
    attemptRunId: row.id,
    lessonId: row.lessonId,
    lessonTitle: row.lesson?.title ?? null,
    snapshotTitle: snapshotMeta(row.definitionSnapshot).title,
    score: row.score,
    maxScore: row.maxScore,
    scorePercent: row.scorePercent,
    completedAt: (row.completedAt ?? row.startedAt).toISOString(),
  };
}

type PairDraft = {
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
  courseRunId: string | null;
  runName: string | null;
  period: string | null;
  pre: ResultRow | null;
  post: ResultRow | null;
};

function pairKey(row: ResultRow): string {
  // Without a run, results still pair per student and course; with a run the
  // run id keeps separate cohorts apart.
  return `${row.schoolId}|${row.courseId}|${row.courseRunId ?? ''}|${row.studentId}`;
}

function startDraft(row: ResultRow): PairDraft {
  return {
    schoolId: row.schoolId,
    schoolName: row.school.name,
    studentId: row.studentId,
    studentName: row.student.name,
    courseId: row.courseId,
    courseTitle: row.course.title,
    courseRunId: row.courseRunId,
    runName: row.courseRun?.name ?? null,
    period: row.courseRun?.period ?? null,
    pre: null,
    post: null,
  };
}

function toComparison(draft: PairDraft): PrePostComparisonDto {
  const pre = toPhaseDto(draft.pre as ResultRow);
  const post = toPhaseDto(draft.post as ResultRow);
  return {
    schoolId: draft.schoolId,
    schoolName: draft.schoolName,
    studentId: draft.studentId,
    studentName: draft.studentName,
    courseId: draft.courseId,
    courseTitle: draft.courseTitle,
    courseRunId: draft.courseRunId,
    runName: draft.runName,
    period: draft.period,
    pre,
    post,
    scoreDelta: post.score - pre.score,
    percentDelta:
      pre.scorePercent === null || post.scorePercent === null
        ? null
        : post.scorePercent - pre.scorePercent,
  };
}

/**
 * Pairs each learner's latest graded PRE and POST attempt in the same run (or
 * course when no run is attributed). Scores always come from immutable
 * AttemptRun rows; lesson definitions and answer specs are never consulted.
 */
export async function comparePrePost(query: PrePostQuery, auth: AuthContext) {
  return withSystem(async (tx) => {
    const where: Prisma.AttemptRunWhereInput = {
      AND: [
        await buildWhere(tx, auth, query),
        {
          lesson: {
            assessmentPhase: { in: [AssessmentPhase.PRE, AssessmentPhase.POST] },
          },
          completedAt: { not: null },
          resultStatus: ActivityResultStatus.GRADED,
        },
      ],
    };
    const rows = await tx.attemptRun.findMany({
      where,
      select: resultSelect,
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      take: 2000,
    });
    const pairs = new Map<string, PairDraft>();
    for (const row of rows) {
      const key = pairKey(row);
      const draft = pairs.get(key) ?? startDraft(row);
      const phase = row.lesson?.assessmentPhase;
      if (phase === AssessmentPhase.PRE && !draft.pre) draft.pre = row;
      if (phase === AssessmentPhase.POST && !draft.post) draft.post = row;
      pairs.set(key, draft);
    }
    const items = [...pairs.values()]
      .filter((draft) => draft.pre && draft.post)
      .map(toComparison);
    return { items };
  });
}
