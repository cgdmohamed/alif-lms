import { Prisma } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, notFound } from '../../utils/http-error.js';
import type { CorrectRunAttendanceInput } from './course-runs.schemas.js';
import { assertRun } from './course-runs.service.js';

const attendanceSelect = Prisma.validator<Prisma.LiveAttendanceSelect>()({
  id: true,
  courseRunId: true,
  sessionId: true,
  userId: true,
  role: true,
  joinedAt: true,
  lastSeenAt: true,
  leftAt: true,
  removedAt: true,
  user: { select: { name: true } },
});

type AttendanceRow = Prisma.LiveAttendanceGetPayload<{ select: typeof attendanceSelect }>;
type Interval = { joinedAt: string; leftAt: string | null };
type IntervalsBySessionAndUser = Map<string, Interval[]>;

/** UUIDs contain no `|`, so this composite key cannot collide. */
function intervalKey(sessionId: string, userId: string): string {
  return `${sessionId}|${userId}`;
}

export type RunAttendanceDto = {
  id: string;
  courseRunId: string | null;
  sessionId: string;
  userId: string;
  name: string;
  role: AttendanceRow['role'];
  joinedAt: string;
  lastSeenAt: string;
  leftAt: string | null;
  removedAt: string | null;
  intervals: Interval[];
};

/** Intervals are read-only history; only the row's stored times may be corrected. */
async function loadIntervals(
  tx: Tx,
  schoolId: string,
  runId: string,
): Promise<IntervalsBySessionAndUser> {
  const rows = await tx.liveAttendanceInterval.findMany({
    where: { schoolId, courseRunId: runId },
    select: { sessionId: true, userId: true, joinedAt: true, leftAt: true },
    orderBy: { joinedAt: 'asc' },
    take: 1000,
  });
  const bySessionAndUser: IntervalsBySessionAndUser = new Map();
  for (const row of rows) {
    const key = intervalKey(row.sessionId, row.userId);
    const list = bySessionAndUser.get(key) ?? [];
    list.push({
      joinedAt: row.joinedAt.toISOString(),
      leftAt: row.leftAt?.toISOString() ?? null,
    });
    bySessionAndUser.set(key, list);
  }
  return bySessionAndUser;
}

function toDto(row: AttendanceRow, bySessionAndUser: IntervalsBySessionAndUser): RunAttendanceDto {
  return {
    id: row.id,
    courseRunId: row.courseRunId,
    sessionId: row.sessionId,
    userId: row.userId,
    name: row.user.name,
    role: row.role,
    joinedAt: row.joinedAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    leftAt: row.leftAt?.toISOString() ?? null,
    removedAt: row.removedAt?.toISOString() ?? null,
    intervals: bySessionAndUser.get(intervalKey(row.sessionId, row.userId)) ?? [],
  };
}

/** School/tenant scope is enforced by the route guards before this trusted read. */
export async function listRunAttendance(schoolId: string, runId: string) {
  return withSystem(async (tx) => {
    await assertRun(tx, schoolId, runId);
    const [rows, bySessionAndUser] = await Promise.all([
      tx.liveAttendance.findMany({
        where: { schoolId, courseRunId: runId },
        select: attendanceSelect,
        orderBy: { joinedAt: 'asc' },
        take: 200,
      }),
      loadIntervals(tx, schoolId, runId),
    ]);
    return { runId, items: rows.map((row) => toDto(row, bySessionAndUser)) };
  });
}

/** Audited correction of a single run-attributed attendance row. */
export async function correctRunAttendance(
  schoolId: string,
  runId: string,
  attendanceId: string,
  input: CorrectRunAttendanceInput,
  auth: AuthContext,
) {
  return withSystem(async (tx) => {
    await assertRun(tx, schoolId, runId);
    const stored = await tx.liveAttendance.findFirst({
      where: { id: attendanceId, schoolId, courseRunId: runId },
      select: attendanceSelect,
    });
    if (!stored) throw notFound('سجل الحضور غير موجود في هذه المجموعة');

    const joinedAt = input.joinedAt ?? stored.joinedAt;
    const leftAt = input.leftAt === undefined ? stored.leftAt : input.leftAt;
    if (leftAt && leftAt < joinedAt) {
      throw badRequest('وقت المغادرة لا يمكن أن يسبق وقت الحضور');
    }

    await tx.liveAttendance.update({
      where: { id: attendanceId },
      data: { joinedAt, leftAt },
    });
    await writeAudit(tx, {
      actorId: auth.userId,
      schoolId,
      action: 'LIVE_ATTENDANCE_CORRECTED',
      targetType: 'LiveAttendance',
      targetId: attendanceId,
      metadata: {
        courseRunId: runId,
        from: { joinedAt: stored.joinedAt.toISOString(), leftAt: stored.leftAt?.toISOString() ?? null },
        to: { joinedAt: joinedAt.toISOString(), leftAt: leftAt?.toISOString() ?? null },
        ...(input.reason ? { reason: input.reason } : {}),
      },
    });

    const bySessionAndUser = await loadIntervals(tx, schoolId, runId);
    return toDto({ ...stored, joinedAt, leftAt }, bySessionAndUser);
  });
}
