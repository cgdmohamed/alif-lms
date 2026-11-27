import {
  LiveModerationActionType,
  LiveQuestionStatus,
  MembershipRole,
  type LiveSession,
} from '@prisma/client';
import { withSystem } from '../../db.js';
import {
  courseAccessDenialMessage,
  evaluateCourseAccess,
} from '../billing/license-access.service.js';
import type { AuthContext } from '../../types/auth.js';
import { conflict, forbidden, notFound } from '../../utils/http-error.js';
import { getSession } from './live.service.js';
import { removeUserFromRoom } from './livekit.service.js';
import type {
  AskQuestionInput,
  ListQuestionsInput,
  ModerateQuestionInput,
  RemoveParticipantInput,
} from './live.schemas.js';

/** A removed participant loses every room interaction, not just token renewal. */
async function assertNotRemoved(sessionId: string, auth: AuthContext): Promise<void> {
  const attendance = await withSystem((tx) =>
    tx.liveAttendance.findUnique({
      where: { sessionId_userId: { sessionId, userId: auth.userId } },
      select: { removedAt: true },
    }),
  );
  if (attendance?.removedAt) throw forbidden('تمت إزالتك من اللقاء');
}

/** The same license/seat/assignment gate as live tokens and course content. */
async function assertParticipantAccess(session: LiveSession, auth: AuthContext): Promise<void> {
  await assertNotRemoved(session.id, auth);
  if (auth.globalRole === 'PLATFORM_OWNER') return;
  await withSystem(async (tx) => {
    const access = await evaluateCourseAccess(tx, {
      schoolId: auth.schoolId ?? session.schoolId,
      courseId: session.courseId,
      userId: auth.userId,
      schoolRole: auth.schoolRole,
      requireAssignment: auth.schoolRole === MembershipRole.STUDENT,
    });
    if (!access.allowed) throw forbidden(courseAccessDenialMessage(access.reason));
  });
}

async function assertCanModerate(session: LiveSession, auth: AuthContext): Promise<void> {
  await assertNotRemoved(session.id, auth);
  if (auth.globalRole === 'PLATFORM_OWNER' || auth.userId === session.instructorId) return;
  if (
    auth.schoolId === session.schoolId &&
    (auth.schoolRole === MembershipRole.SCHOOL_ADMIN ||
      auth.schoolRole === MembershipRole.SCHOOL_TEACHER)
  ) {
    return;
  }
  throw forbidden('فقط المحاضر أو إدارة المدرسة يمكنهم إدارة اللقاء');
}

type PublicQuestion = {
  id: string;
  body: string;
  status: LiveQuestionStatus;
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
  author: { name: string };
  isMine: boolean;
};

function toPublicQuestion(
  question: { id: string; body: string; status: LiveQuestionStatus; answer: string | null; createdAt: Date; answeredAt: Date | null; userId: string; author: { name: string } },
  viewerId: string,
): PublicQuestion {
  return {
    id: question.id,
    body: question.body,
    status: question.status,
    answer: question.answer,
    createdAt: question.createdAt.toISOString(),
    answeredAt: question.answeredAt?.toISOString() ?? null,
    author: { name: question.author.name },
    isMine: question.userId === viewerId,
  };
}

export async function askQuestion(
  sessionId: string,
  auth: AuthContext,
  input: AskQuestionInput,
): Promise<PublicQuestion> {
  const session = await getSession(sessionId, auth);
  await assertParticipantAccess(session, auth);
  return withSystem(async (tx) => {
    const recent = await tx.liveQuestion.count({
      where: {
        sessionId,
        userId: auth.userId,
        createdAt: { gte: new Date(Date.now() - 60_000) },
      },
    });
    if (recent >= 5) throw conflict('أرسلت أسئلة كثيرة؛ انتظر قليلاً قبل المحاولة مجدداً');

    const question = await tx.liveQuestion.create({
      data: { schoolId: session.schoolId, sessionId, userId: auth.userId, body: input.body },
      include: { author: { select: { name: true } } },
    });
    return toPublicQuestion(question, auth.userId);
  });
}

export async function listQuestions(
  sessionId: string,
  auth: AuthContext,
  filters: ListQuestionsInput,
): Promise<PublicQuestion[]> {
  const session = await getSession(sessionId, auth);
  await assertNotRemoved(sessionId, auth);
  const canModerate =
    auth.globalRole === 'PLATFORM_OWNER' ||
    auth.userId === session.instructorId ||
    (auth.schoolId === session.schoolId &&
      (auth.schoolRole === MembershipRole.SCHOOL_ADMIN ||
        auth.schoolRole === MembershipRole.SCHOOL_TEACHER));
  return withSystem(async (tx) => {
    const questions = await tx.liveQuestion.findMany({
      where: {
        sessionId,
        ...(filters.after ? { createdAt: { gt: filters.after } } : {}),
        ...(canModerate ? {} : { status: { in: [LiveQuestionStatus.PENDING, LiveQuestionStatus.ANSWERED] } }),
      },
      include: { author: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
      take: filters.limit,
    });
    return questions.map((question) => toPublicQuestion(question, auth.userId));
  });
}

export async function moderateQuestion(
  sessionId: string,
  questionId: string,
  auth: AuthContext,
  input: ModerateQuestionInput,
): Promise<PublicQuestion> {
  const session = await getSession(sessionId, auth);
  await assertCanModerate(session, auth);
  return withSystem(async (tx) => {
    const question = await tx.liveQuestion.findFirst({ where: { id: questionId, sessionId } });
    if (!question) throw notFound('السؤال غير موجود');

    const status =
      input.action === 'ANSWER'
        ? LiveQuestionStatus.ANSWERED
        : input.action === 'HIDE'
          ? LiveQuestionStatus.HIDDEN
          : LiveQuestionStatus.REMOVED;
    const updated = await tx.liveQuestion.update({
      where: { id: question.id },
      data: {
        status,
        ...(input.action === 'ANSWER' ? { answer: input.answer, answeredAt: new Date() } : {}),
      },
      include: { author: { select: { name: true } } },
    });
    await tx.liveModerationAction.create({
      data: {
        schoolId: session.schoolId,
        sessionId,
        actorId: auth.userId,
        targetUserId: question.userId,
        action:
          input.action === 'ANSWER'
            ? LiveModerationActionType.QUESTION_ANSWERED
            : input.action === 'HIDE'
              ? LiveModerationActionType.QUESTION_HIDDEN
              : LiveModerationActionType.QUESTION_REMOVED,
        reason: input.reason,
      },
    });
    return toPublicQuestion(updated, auth.userId);
  });
}

export async function setHandRaised(
  sessionId: string,
  auth: AuthContext,
  raised: boolean,
): Promise<{ raised: boolean }> {
  const session = await getSession(sessionId, auth);
  await assertParticipantAccess(session, auth);
  await withSystem(async (tx) => {
    if (raised) {
      await tx.liveHandRaise.upsert({
        where: { sessionId_userId: { sessionId, userId: auth.userId } },
        create: { schoolId: session.schoolId, sessionId, userId: auth.userId },
        update: { clearedAt: null, raisedAt: new Date() },
      });
    } else {
      await tx.liveHandRaise.updateMany({
        where: { sessionId, userId: auth.userId, clearedAt: null },
        data: { clearedAt: new Date() },
      });
    }
  });
  return { raised };
}

export async function listHands(
  sessionId: string,
  auth: AuthContext,
): Promise<Array<{ userId: string; name: string; raisedAt: string }>> {
  const session = await getSession(sessionId, auth);
  await assertCanModerate(session, auth);
  return withSystem(async (tx) => {
    const hands = await tx.liveHandRaise.findMany({
      where: { sessionId, clearedAt: null },
      include: { user: { select: { name: true } } },
      orderBy: { raisedAt: 'asc' },
      take: 50,
    });
    return hands.map((hand) => ({
      userId: hand.userId,
      name: hand.user.name,
      raisedAt: hand.raisedAt.toISOString(),
    }));
  });
}

export async function clearHand(
  sessionId: string,
  targetUserId: string,
  auth: AuthContext,
): Promise<{ count: number }> {
  const session = await getSession(sessionId, auth);
  await assertCanModerate(session, auth);
  return withSystem(async (tx) => {
    const result = await tx.liveHandRaise.updateMany({
      where: { sessionId, userId: targetUserId, clearedAt: null },
      data: { clearedAt: new Date() },
    });
    await tx.liveModerationAction.create({
      data: {
        schoolId: session.schoolId,
        sessionId,
        actorId: auth.userId,
        targetUserId,
        action: LiveModerationActionType.HAND_CLEARED,
      },
    });
    return { count: result.count };
  });
}

export async function removeParticipant(
  sessionId: string,
  targetUserId: string,
  auth: AuthContext,
  input: RemoveParticipantInput,
): Promise<{ count: number }> {
  const session = await getSession(sessionId, auth);
  await assertCanModerate(session, auth);
  if (targetUserId === session.instructorId) throw forbidden('لا يمكن إزالة محاضر الجلسة');
  const result = await withSystem(async (tx) => {
    const attendance = await tx.liveAttendance.findUnique({
      where: { sessionId_userId: { sessionId, userId: targetUserId } },
      select: { identity: true },
    });
    const now = new Date();
    const updated = await tx.liveAttendance.updateMany({
      where: { sessionId, userId: targetUserId, removedAt: null },
      data: { leftAt: now, removedAt: now },
    });
    await tx.liveModerationAction.create({
      data: {
        schoolId: session.schoolId,
        sessionId,
        actorId: auth.userId,
        targetUserId,
        action: LiveModerationActionType.PARTICIPANT_REMOVED,
        reason: input.reason,
      },
    });
    return { count: updated.count, identity: attendance?.identity ?? null };
  });

  // Removal must end every live device connection, not just block future token renewals.
  if (result.count > 0) {
    await removeUserFromRoom({
      sessionId,
      roomName: session.roomName,
      userId: targetUserId,
      knownIdentity: result.identity,
    });
  }
  return { count: result.count };
}

/** Moderator-only attendance list. Device-scoped identity values stay server-side. */
export async function listAttendance(sessionId: string, auth: AuthContext) {
  const session = await getSession(sessionId, auth);
  await assertCanModerate(session, auth);
  return withSystem(async (tx) => {
    const [rows, intervals] = await Promise.all([
      tx.liveAttendance.findMany({
        where: { sessionId },
        include: { user: { select: { name: true } } },
        orderBy: { joinedAt: 'asc' },
        take: 200,
      }),
      tx.liveAttendanceInterval.findMany({
        where: { sessionId },
        select: { userId: true, joinedAt: true, leftAt: true },
        orderBy: { joinedAt: 'asc' },
        take: 1000,
      }),
    ]);
    const byUser = new Map<string, Array<{ joinedAt: string; leftAt: string | null }>>();
    for (const interval of intervals) {
      const list = byUser.get(interval.userId) ?? [];
      list.push({
        joinedAt: interval.joinedAt.toISOString(),
        leftAt: interval.leftAt?.toISOString() ?? null,
      });
      byUser.set(interval.userId, list);
    }
    return rows.map((row) => ({
      userId: row.userId,
      name: row.user.name,
      role: row.role,
      joinedAt: row.joinedAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      leftAt: row.leftAt?.toISOString() ?? null,
      removedAt: row.removedAt?.toISOString() ?? null,
      intervals: byUser.get(row.userId) ?? [],
    }));
  });
}

export async function sessionSummary(sessionId: string, auth: AuthContext) {
  const session = await getSession(sessionId, auth);
  await assertCanModerate(session, auth);
  return withSystem(async (tx) => {
    const [participants, questions, openHands] = await Promise.all([
      tx.liveAttendance.groupBy({
        by: ['role'],
        where: { sessionId },
        _count: { _all: true },
      }),
      tx.liveQuestion.groupBy({
        by: ['status'],
        where: { sessionId },
        _count: { _all: true },
      }),
      tx.liveHandRaise.count({ where: { sessionId, clearedAt: null } }),
    ]);
    return {
      participants: participants.map((row) => ({ role: row.role, count: row._count._all })),
      questions: questions.map((row) => ({ status: row.status, count: row._count._all })),
      openHands,
    };
  });
}
