import {
  CourseAccessRequestStatus,
  CourseStatus,
  MembershipRole,
  type CourseAccessRequest,
} from '@prisma/client';
import { withDb, withSystem, type DbContext } from '../../db.js';
import { evaluateCourseAccess } from '../billing/license-access.service.js';
import { conflict, forbidden, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import {
  notifyAccessRequestCreated,
  notifyAccessRequestResolved,
} from '../notifications/notification.events.js';
import type {
  CourseAccessRequestInput,
  ResolveAccessRequestInput,
} from './library.schemas.js';

const requestInclude = {
  course: { select: { id: true, title: true } },
  school: { select: { id: true, name: true } },
  requestedBy: { select: { id: true, name: true, email: true } },
  resolvedBy: { select: { id: true, name: true } },
} as const;

type PublicAccessRequest = Pick<
  CourseAccessRequest,
  | 'id'
  | 'schoolId'
  | 'courseId'
  | 'requestedSeats'
  | 'note'
  | 'status'
  | 'createdAt'
  | 'updatedAt'
  | 'resolvedAt'
> & {
  course: { id: string; title: string };
  school: { id: string; name: string };
  requestedBy: { id: string; name: string; email: string };
  resolvedBy: { id: string; name: string } | null;
};

function toPublicRequest(request: PublicAccessRequest): PublicAccessRequest {
  return request;
}

function requireSchool(ctx: DbContext): { schoolId: string; userId: string } {
  if (ctx.isPlatform || !ctx.schoolId || !ctx.userId) {
    throw forbidden('هذا الإجراء لأدمن المدرسة فقط');
  }
  return { schoolId: ctx.schoolId, userId: ctx.userId };
}

/** School admins request a license; the owner reviews it later in Billing. */
export async function createCourseAccessRequest(
  courseId: string,
  input: CourseAccessRequestInput,
  ctx: DbContext,
) {
  const { schoolId, userId } = requireSchool(ctx);
  const created = await withDb(ctx, async (tx) => {
    const course = await tx.course.findUnique({ where: { id: courseId } });
    if (!course || course.status !== CourseStatus.PUBLISHED) {
      throw notFound('الدورة غير موجودة');
    }

    const access = await evaluateCourseAccess(tx, {
      schoolId,
      courseId,
      schoolRole: MembershipRole.SCHOOL_ADMIN,
      requireAssignment: false,
    });
    if (access.allowed) throw conflict('لديك وصول بالفعل إلى هذه الدورة');

    const pending = await tx.courseAccessRequest.findFirst({
      where: { schoolId, courseId, status: CourseAccessRequestStatus.PENDING },
      select: { id: true },
    });
    if (pending) throw conflict('تم إرسال طلب الوصول بالفعل');

    const request = await tx.courseAccessRequest.upsert({
      where: { schoolId_courseId: { schoolId, courseId } },
      create: {
        schoolId,
        courseId,
        requestedById: userId,
        requestedSeats: input.seats ?? 5,
        note: input.note,
        status: CourseAccessRequestStatus.PENDING,
      },
      update: {
        requestedById: userId,
        requestedSeats: input.seats ?? 5,
        note: input.note,
        status: CourseAccessRequestStatus.PENDING,
        resolvedById: null,
        resolvedAt: null,
      },
      include: requestInclude,
    });

    await writeAudit(tx, {
      actorId: userId,
      action: 'COURSE_ACCESS_REQUESTED',
      targetType: 'CourseAccessRequest',
      targetId: request.id,
      schoolId,
      metadata: { courseId, requestedSeats: request.requestedSeats },
    });

    return request;
  });
  await notifyAccessRequestCreated(created).catch(() => undefined);
  return toPublicRequest(created);
}

/** Requests belonging to the caller's school, used to show the pending state on catalog cards. */
export function listMyCourseAccessRequests(ctx: DbContext) {
  const { schoolId } = requireSchool(ctx);
  return withDb(ctx, async (tx) => {
    const rows = await tx.courseAccessRequest.findMany({
      where: { schoolId },
      orderBy: { createdAt: 'desc' },
      include: requestInclude,
    });
    return rows.map(toPublicRequest);
  });
}

export function listCourseAccessRequests(
  ctx: DbContext,
  paging: Pagination,
  filters: { status?: CourseAccessRequestStatus; schoolId?: string },
) {
  if (!ctx.isPlatform) throw forbidden('هذا الإجراء لمدير المنصة فقط');
  return withSystem(async (tx) => {
    const where = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.schoolId ? { schoolId: filters.schoolId } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.courseAccessRequest.findMany({
        where,
        ...pageSkipTake(paging),
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        include: requestInclude,
      }),
      tx.courseAccessRequest.count({ where }),
    ]);
    return paginate(
      rows.map(toPublicRequest),
      total,
      paging,
    );
  });
}

/** Resolving a request records the owner decision; it does not itself grant a license. */
export async function resolveCourseAccessRequest(
  requestId: string,
  input: ResolveAccessRequestInput,
  actorId: string,
) {
  const resolved = await withSystem(async (tx) => {
    const existing = await tx.courseAccessRequest.findUnique({ where: { id: requestId } });
    if (!existing) throw notFound('طلب الوصول غير موجود');
    if (existing.status !== CourseAccessRequestStatus.PENDING) {
      throw conflict('تمت معالجة هذا الطلب بالفعل');
    }

    const request = await tx.courseAccessRequest.update({
      where: { id: requestId },
      data: {
        status: input.status,
        resolvedById: actorId,
        resolvedAt: new Date(),
      },
      include: requestInclude,
    });

    await writeAudit(tx, {
      actorId,
      action:
        input.status === CourseAccessRequestStatus.FULFILLED
          ? 'COURSE_ACCESS_REQUEST_FULFILLED'
          : 'COURSE_ACCESS_REQUEST_DISMISSED',
      targetType: 'CourseAccessRequest',
      targetId: requestId,
      schoolId: request.schoolId,
      metadata: { courseId: request.courseId },
    });

    return request;
  });
  await notifyAccessRequestResolved(resolved).catch(() => undefined);
  return toPublicRequest(resolved);
}
