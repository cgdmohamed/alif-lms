import { AssignmentTarget, MembershipRole, MembershipStatus, type Prisma } from '@prisma/client';
import { withDb, withSystem, type DbContext } from '../../db.js';
import { forbidden, notFound } from '../../utils/http-error.js';
import { evaluateCourseAccess, listEffectiveStudentIds } from '../billing/license-access.service.js';
import { getDirectSchoolId } from '../individuals/direct-school.js';
import { entitledCourseFilter } from '../individuals/individual-access.provider.js';
import { individualVisibility } from '../live/live.service.js';

const ACTIVITY_LIMIT = 8;

/**
 * Note authors may be platform staff with no membership in the school, so their
 * User rows are invisible under a school admin's tenant RLS context. Resolve only
 * the ids already read from that school's notes through a trusted lookup, and
 * expose only id/name. No broad user query is performed.
 */
async function trustedNoteAuthorNames(authorIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(authorIds)];
  if (ids.length === 0) return new Map();
  return withSystem(async (tx) => {
    const authors = await tx.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(authors.map((author) => [author.id, author.name]));
  });
}

type ActivityItem = {
  at: Date;
  type: 'ATTEMPT' | 'SUBMISSION' | 'ATTENDANCE' | 'PROGRESS';
  label: string;
};

/**
 * Comprehensive read-only view of one student. All reads run through `withDb`
 * with the caller's context so RLS still confines the data to the right school.
 */
export async function getStudentProfile(
  ctx: DbContext,
  schoolId: string,
  membershipId: string,
) {
  // Individual learners have no assignments: entitlements are their course list.
  const isDirect = schoolId === (await getDirectSchoolId());
  return withDb(ctx, async (tx) => {
    const membership = await tx.schoolMembership.findFirst({
      where: { id: membershipId, schoolId, role: MembershipRole.STUDENT },
      include: {
        user: { select: { id: true, name: true, email: true, createdAt: true } },
        classGroup: { select: { id: true, name: true } },
        school: { select: { id: true, name: true, code: true } },
      },
    });
    if (!membership) throw notFound('الطالب غير موجود في هذه المدرسة');

    const studentId = membership.userId;

    const assignmentRows = await tx.assignment.findMany({
      where: {
        schoolId,
        OR: [
          { target: AssignmentTarget.STUDENT, studentId },
          ...(membership.classGroupId
            ? [{ target: AssignmentTarget.CLASS, classGroupId: membership.classGroupId }]
            : []),
        ],
      },
      select: {
        courseId: true,
        target: true,
        dueAt: true,
        classGroup: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const assignmentByCourse = new Map<string, (typeof assignmentRows)[number]>();
    for (const row of assignmentRows) {
      if (!assignmentByCourse.has(row.courseId)) assignmentByCourse.set(row.courseId, row);
    }
    // Entitlement rows are platform-context only; the filter is this learner's own.
    const entitled = isDirect
      ? await withSystem((system) =>
          system.course.findMany({ where: entitledCourseFilter(studentId), select: { id: true } }),
        )
      : [];
    const courseIds = [...new Set([...assignmentByCourse.keys(), ...entitled.map((row) => row.id)])];

    const courses = await tx.course.findMany({
      where: { id: { in: courseIds } },
      select: { id: true, title: true, status: true },
      orderBy: { title: 'asc' },
    });

    const liveQuery = {
      select: {
        id: true,
        status: true,
        scheduledAt: true,
        startedAt: true,
        endedAt: true,
        deliverySource: true,
        recordingKey: true,
        course: { select: { title: true } },
        attendance: {
          where: { userId: studentId, role: 'LEARNER' },
          select: { joinedAt: true, lastSeenAt: true, leftAt: true },
          take: 1,
        },
      },
      orderBy: { scheduledAt: 'desc' },
      take: 20,
    } satisfies Prisma.LiveSessionFindManyArgs;

    const [progressRows, attempts, submissions, liveSessions, completions, achievements] = await Promise.all([
      tx.progress.findMany({
        where: { schoolId, studentId, courseId: { in: courseIds } },
        select: { courseId: true, pct: true, completedLessons: true, totalLessons: true, updatedAt: true },
      }),
      tx.attempt.findMany({
        where: { schoolId, studentId },
        select: {
          score: true,
          isCorrect: true,
          attemptedAt: true,
          lesson: {
            select: {
              title: true,
              module: { select: { courseId: true, course: { select: { title: true } } } },
            },
          },
          run: { select: { courseId: true, mode: true } },
        },
        orderBy: { attemptedAt: 'desc' },
        take: 300,
      }),
      tx.submission.findMany({
        where: { schoolId, studentId },
        select: {
          id: true,
          status: true,
          points: true,
          feedback: true,
          submittedAt: true,
          gradedAt: true,
          lesson: {
            select: {
              title: true,
              maxPoints: true,
              module: { select: { courseId: true, course: { select: { title: true } } } },
            },
          },
        },
        orderBy: { submittedAt: 'desc' },
        take: 60,
      }),
      isDirect
        ? withSystem((system) =>
            system.liveSession.findMany({ where: individualVisibility({ userId: studentId }), ...liveQuery }),
          )
        : tx.liveSession.findMany({ where: { schoolId, courseId: { in: courseIds } }, ...liveQuery }),
      tx.lessonCompletion.findMany({
        where: { schoolId, studentId },
        select: { courseId: true, lessonId: true, completedAt: true },
        orderBy: { completedAt: 'asc' },
      }),
      tx.studentAchievement.findMany({
        where: { schoolId, studentId },
        select: { key: true, earnedAt: true, courseTitle: true },
        orderBy: [{ earnedAt: 'desc' }, { key: 'asc' }],
      }),
    ]);

    const completionsByCourse = new Map<string, typeof completions>();
    const dailyCompletions = new Map<string, number>();
    for (const completion of completions) {
      const items = completionsByCourse.get(completion.courseId) ?? [];
      items.push(completion);
      completionsByCourse.set(completion.courseId, items);
      const day = completion.completedAt.toISOString().slice(0, 10);
      dailyCompletions.set(day, (dailyCompletions.get(day) ?? 0) + 1);
    }

    const progressByCourse = new Map(progressRows.map((row) => [row.courseId, row]));

    const attemptsByCourse = new Map<string, { count: number; correct: number; score: number }>();
    for (const attempt of attempts) {
      // New runs keep the course id even if the source lesson was later removed.
      const courseId = attempt.run?.courseId ?? attempt.lesson?.module.courseId;
      if (!courseId) continue;
      const stats = attemptsByCourse.get(courseId) ?? { count: 0, correct: 0, score: 0 };
      stats.count += 1;
      stats.correct += attempt.isCorrect ? 1 : 0;
      stats.score += attempt.score;
      attemptsByCourse.set(courseId, stats);
    }

    const courseViews = [];
    for (const course of courses) {
      const params = { schoolId, courseId: course.id, userId: studentId, schoolRole: MembershipRole.STUDENT };
      const access = isDirect
        ? await withSystem((system) => evaluateCourseAccess(system, params))
        : await evaluateCourseAccess(tx, params);
      const quiz = attemptsByCourse.get(course.id) ?? { count: 0, correct: 0, score: 0 };
      const assignment = assignmentByCourse.get(course.id);
      courseViews.push({
        courseId: course.id,
        title: course.title,
        courseStatus: course.status,
        assignment: assignment
          ? {
              target: assignment.target,
              className: assignment.classGroup?.name ?? null,
              dueAt: assignment.dueAt,
            }
          : null,
        license: access.license
          ? {
              status: access.license.status,
              seats: access.seats,
              used: access.used,
              remaining: access.remaining,
              expiresAt: access.license.expiresAt,
            }
          : null,
        access: { allowed: access.allowed, reason: access.reason ?? null, assigned: access.assigned },
        progress: progressByCourse.get(course.id) ?? null,
        completedLessonIds: (completionsByCourse.get(course.id) ?? []).map(item => item.lessonId),
        quiz: {
          attempts: quiz.count,
          correct: quiz.correct,
          totalScore: quiz.score,
          averageScore: quiz.count ? Math.round((quiz.score / quiz.count) * 100) / 100 : 0,
        },
      });
    }

    const submissionViews = submissions.map((submission) => ({
      id: submission.id,
      lessonTitle: submission.lesson.title,
      courseTitle: submission.lesson.module.course.title,
      courseId: submission.lesson.module.courseId,
      status: submission.status,
      points: submission.points,
      maxPoints: submission.lesson.maxPoints,
      feedback: submission.feedback,
      submittedAt: submission.submittedAt,
      gradedAt: submission.gradedAt,
    }));

    const liveViews = liveSessions.map((session) => {
      const { recordingKey, ...safe } = session;
      const record = session.attendance[0];
      return {
        ...safe,
        hasRecording: Boolean(recordingKey),
        hasAttendance: Boolean(record),
        attendance: record ?? null,
      };
    });

    const activity: ActivityItem[] = [
      ...attempts.slice(0, 5).map((item) => ({
        at: item.attemptedAt,
        type: 'ATTEMPT' as const,
        label: `إجابة على ${item.lesson?.title ?? 'نشاط محفوظ'} — ${item.isCorrect ? 'صحيحة' : 'خاطئة'}`,
      })),
      ...submissions.slice(0, 5).map((item) => ({
        at: item.submittedAt,
        type: 'SUBMISSION' as const,
        label: `تسليم ${item.lesson.title}`,
      })),
      ...liveViews
        .filter((item) => item.attendance)
        .map((item) => ({
          at: item.attendance!.joinedAt,
          type: 'ATTENDANCE' as const,
          label: `انضم إلى جلسة ${item.course.title}`,
        })),
      ...progressRows.map((item) => ({
        at: item.updatedAt,
        type: 'PROGRESS' as const,
        label: `تقدّم ${item.pct}% في دورة`,
      })),
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, ACTIVITY_LIMIT);

    return {
      identity: {
        userId: studentId,
        membershipId: membership.id,
        name: membership.user.name,
        email: membership.user.email,
        // Only the student, their school admin and the platform owner see the code.
        studentCode:
          ctx.isPlatform || ctx.schoolRole === MembershipRole.SCHOOL_ADMIN || ctx.userId === studentId
            ? membership.studentCode
            : null,
        status: membership.status,
        joinedAt: membership.createdAt,
        userJoinedAt: membership.user.createdAt,
        classGroup: membership.classGroup,
        school: membership.school,
      },
      summary: {
        assignedCourses: courseIds.length,
        accessibleCourses: courseViews.filter((item) => item.access.allowed).length,
        averageProgress: courseViews.length
          ? Math.round(
              courseViews.reduce((sum, item) => sum + (item.progress?.pct ?? 0), 0) /
                courseViews.length,
            )
          : 0,
        quizAttempts: attempts.length,
        submissions: submissions.length,
        attendedSessions: liveViews.filter((item) => item.hasAttendance).length,
      },
      achievements,
      completionHistoryAsOf: new Date().toISOString().slice(0, 10),
      completionHistory: [...dailyCompletions].map(([day, count]) => ({ day, count })),
      courses: courseViews,
      submissions: submissionViews,
      liveSessions: liveViews,
      activity,
    };
  });
}

/** Comprehensive read-only view of one school for platform owners and its staff. */
export async function getSchoolProfile(ctx: DbContext, schoolId: string) {
  return withDb(ctx, async (tx) => {
    const school = await tx.school.findFirst({
      where: { id: schoolId },
      include: {
        _count: { select: { memberships: true, licenses: true, invoices: true, liveSessions: true } },
      },
    });
    if (!school) throw notFound('المدرسة غير موجودة');

    const [members, classes, licenses, assignments, invoices, liveSessions, activity, documents, notes] =
      await Promise.all([
        tx.schoolMembership.findMany({
          where: { schoolId },
          select: {
            id: true,
            role: true,
            status: true,
            studentCode: true,
            createdAt: true,
            user: { select: { id: true, name: true, email: true } },
            classGroup: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        tx.classGroup.findMany({
          where: { schoolId },
          select: {
            id: true,
            name: true,
            grade: true,
            memberships: {
              where: { role: MembershipRole.STUDENT, status: MembershipStatus.ACTIVE },
              select: { id: true },
            },
          },
          orderBy: { name: 'asc' },
        }),
        tx.license.findMany({
          where: { schoolId },
          select: {
            id: true,
            complimentary: true,
            status: true,
            seats: true,
            periodMonths: true,
            expiresAt: true,
            activatedAt: true,
            course: { select: { id: true, title: true } },
          },
          orderBy: { expiresAt: 'desc' },
        }),
        tx.assignment.findMany({
          where: { schoolId },
          select: {
            id: true,
            target: true,
            dueAt: true,
            createdAt: true,
            course: { select: { id: true, title: true } },
            classGroup: { select: { name: true } },
            student: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        tx.invoice.findMany({
          where: { schoolId },
          select: {
            id: true,
            number: true,
            status: true,
            totalHalalas: true,
            paidAmountHalalas: true,
            vatAmountHalalas: true,
            issuedAt: true,
            dueAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }),
        tx.liveSession.findMany({
          where: { schoolId },
          select: {
            id: true,
            status: true,
            scheduledAt: true,
            startedAt: true,
            endedAt: true,
            deliverySource: true,
            recordingKey: true,
            course: { select: { title: true } },
            _count: { select: { attendance: true } },
          },
          orderBy: { scheduledAt: 'desc' },
          take: 20,
        }),
        tx.auditLog.findMany({
          where: { schoolId },
          select: {
            id: true,
            action: true,
            targetType: true,
            actorId: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: ACTIVITY_LIMIT,
        }),
        tx.schoolDocument.findMany({
          where: { schoolId },
          select: {
            id: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        tx.schoolInternalNote.findMany({
          where: { schoolId },
          select: {
            id: true,
            body: true,
            createdAt: true,
            authorId: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      ]);

    const noteAuthorNames = await trustedNoteAuthorNames(notes.map((note) => note.authorId));
    // Customer-actor audit rows have no staff actor; they never appear in a
    // school 360 anyway, but the lookup stays null-safe.
    const actorIds = [
      ...new Set(activity.map((item) => item.actorId).filter((id): id is string => Boolean(id))),
    ];
    const actors = actorIds.length
      ? await tx.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true },
        })
      : [];
    const actorNames = new Map(actors.map((actor) => [actor.id, actor.name]));

    const licenseViews = [];
    for (const license of licenses) {
      const studentIds = await listEffectiveStudentIds(tx, schoolId, license.course.id);
      licenseViews.push({
        id: license.id,
        complimentary: license.complimentary,
        course: license.course,
        status: license.status,
        seats: license.seats,
        used: studentIds.length,
        remaining: Math.max(0, license.seats - studentIds.length),
        periodMonths: license.periodMonths,
        activatedAt: license.activatedAt,
        expiresAt: license.expiresAt,
      });
    }

    const totalInvoicedHalalas = invoices.reduce((sum, item) => sum + item.totalHalalas, 0);
    const totalPaidHalalas = invoices.reduce((sum, item) => sum + item.paidAmountHalalas, 0);
    const activeLicenses = licenseViews.filter((item) => item.status === 'ACTIVE');

    return {
      school: {
        id: school.id,
        name: school.name,
        code: school.code,
        vatNumber: school.vatNumber,
        address: school.address,
        contactName: school.contactName,
        contactPhone: school.contactPhone,
        contactEmail: school.contactEmail,
        status: school.status,
        primaryAdminMembershipId: school.primaryAdminMembershipId,
        liveDeliveryMode: school.liveDeliveryMode,
        createdAt: school.createdAt,
        counts: school._count,
      },
      stats: {
        students: members.filter((item) => item.role === MembershipRole.STUDENT).length,
        staff: members.filter((item) => item.role !== MembershipRole.STUDENT).length,
        activeStudents: members.filter(
          (item) => item.role === MembershipRole.STUDENT && item.status === MembershipStatus.ACTIVE,
        ).length,
        classes: classes.length,
        activeLicenses: activeLicenses.length,
        seats: activeLicenses.reduce((sum, item) => sum + item.seats, 0),
        seatsUsed: activeLicenses.reduce((sum, item) => sum + item.used, 0),
        totalInvoicedHalalas,
        totalPaidHalalas,
        outstandingHalalas: Math.max(0, totalInvoicedHalalas - totalPaidHalalas),
      },
      members: members.map((member) => ({
        membershipId: member.id,
        userId: member.user.id,
        name: member.user.name,
        email: member.user.email,
        role: member.role,
        status: member.status,
        studentCode: member.studentCode,
        classGroup: member.classGroup,
        joinedAt: member.createdAt,
        isPrimary: member.id === school.primaryAdminMembershipId,
      })),
      classes: classes.map((item) => ({
        id: item.id,
        name: item.name,
        grade: item.grade,
        studentCount: item.memberships.length,
      })),
      licenses: licenseViews,
      assignments: assignments.map((item) => ({
        id: item.id,
        course: item.course,
        target: item.target,
        className: item.classGroup?.name ?? null,
        studentName: item.student?.name ?? null,
        dueAt: item.dueAt,
        createdAt: item.createdAt,
      })),
      billing: {
        invoices: invoices.map((item) => ({
          id: item.id,
          number: item.number,
          status: item.status,
          totalHalalas: item.totalHalalas,
          paidAmountHalalas: item.paidAmountHalalas,
          vatAmountHalalas: item.vatAmountHalalas,
          issuedAt: item.issuedAt,
          dueAt: item.dueAt,
          createdAt: item.createdAt,
        })),
      },
      liveSessions: liveSessions.map((session) => {
        const { recordingKey, ...safe } = session;
        return { ...safe, hasRecording: Boolean(recordingKey) };
      }),
      activity: activity.map((item) => ({
        id: item.id,
        action: item.action,
        targetType: item.targetType,
        actorName: item.actorId ? actorNames.get(item.actorId) ?? '—' : '—',
        createdAt: item.createdAt,
      })),
      documents: documents.map((document) => ({
        id: document.id,
        fileName: document.fileName,
        mimeType: document.mimeType,
        sizeBytes: document.sizeBytes,
        createdAt: document.createdAt,
      })),
      internalNotes: notes.map((note) => ({
        id: note.id,
        body: note.body,
        createdAt: note.createdAt,
        authorId: note.authorId,
        authorName: noteAuthorNames.get(note.authorId) ?? '—',
      })),
    };
  });
}

/** Student's own 360 payload — same builder, with the school fixed to the caller's context. */
export async function getMyProfile(ctx: DbContext) {
  if (!ctx.schoolId) throw forbidden('لا يوجد سياق مدرسة في هذه الجلسة');
  const membershipId = await withDb(ctx, async (tx) => {
    const membership = await tx.schoolMembership.findFirst({
      where: {
        userId: ctx.userId,
        schoolId: ctx.schoolId,
        role: MembershipRole.STUDENT,
        status: MembershipStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!membership) throw forbidden('هذا الملف متاح للطلاب فقط');
    return membership.id;
  });
  return getStudentProfile(ctx, ctx.schoolId, membershipId);
}
