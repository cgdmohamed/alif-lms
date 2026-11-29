import {
  AnnouncementAudience,
  AnnouncementStatus,
  GlobalRole,
  MembershipRole,
  NotificationCategory,
  NotificationType,
  type Announcement,
} from '@prisma/client';
import { withDb, withSystem } from '../../db.js';
import { logger } from '../../middleware/logger.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../../utils/http-error.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import { notifyUsers } from '../notifications/notification.service.js';
import type {
  AnnouncementAudienceInput,
  AnnouncementListQuery,
  CreateAnnouncementInput,
} from './announcement.schemas.js';

type AnnouncementScope = { isOwner: boolean; schoolId?: string };
type AnnouncementFilter = Pick<AnnouncementListQuery, 'schoolId' | 'status'>;
type AnnouncementMessage = { id: string; title: string; body: string; sentAt: string | null };
type AudienceRecord = {
  audience: AnnouncementAudience;
  schoolId?: string | null;
  platformRole?: GlobalRole | null;
  schoolRole?: MembershipRole | null;
  classGroupId?: string | null;
  courseRunId?: string | null;
};
type AnnouncementStats = { delivered: number; read: number; unread: number; readRate: number };
type AnnouncementDto = Omit<
  Announcement,
  'scheduledAt' | 'sentAt' | 'cancelledAt' | 'createdAt' | 'updatedAt'
> & {
  scheduledAt: string | null;
  sentAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  stats: AnnouncementStats;
};

/** Platform owner and school admin only; no new static permission is introduced. */
export function announcementScope(auth: AuthContext | undefined): AnnouncementScope {
  if (!auth) throw forbidden('غير مصرح');
  if (effectiveGlobalRoles(auth).includes(GlobalRole.PLATFORM_OWNER)) {
    return { isOwner: true };
  }
  if (auth.schoolRole === MembershipRole.SCHOOL_ADMIN && auth.schoolId) {
    return { isOwner: false, schoolId: auth.schoolId };
  }
  throw forbidden('هذا الإجراء لمدير المنصة أو أدمن المدرسة فقط');
}

function assertAudienceScope(scope: AnnouncementScope, input: AnnouncementAudienceInput) {
  const platformAudience =
    input.audience === AnnouncementAudience.PLATFORM_ALL ||
    input.audience === AnnouncementAudience.PLATFORM_ROLE;
  if (platformAudience && !scope.isOwner) {
    throw forbidden('الجمهور العام للمنصة مخصص لمدير المنصة فقط');
  }
  if (!platformAudience && !scope.isOwner && input.schoolId !== scope.schoolId) {
    throw forbidden('لا توجد صلاحية على هذه المدرسة');
  }
}

function audienceLabel(input: AudienceRecord): string {
  const ownerRoleLabels: Record<string, string> = {
    PLATFORM_OWNER: 'مدير المنصة',
    PLATFORM_INSTRUCTOR: 'المحاضرون',
    PLATFORM_OPERATIONS: 'العمليات',
    PLATFORM_CONTENT_MANAGER: 'إدارة المحتوى',
    PLATFORM_FINANCE: 'المالية',
  };
  const schoolRoleLabels: Record<string, string> = {
    SCHOOL_ADMIN: 'أدمن المدرسة',
    SCHOOL_TEACHER: 'المعلمون',
    STUDENT: 'الطلاب',
  };
  switch (input.audience) {
    case AnnouncementAudience.PLATFORM_ALL:
      return 'جميع مستخدمي المنصة';
    case AnnouncementAudience.PLATFORM_ROLE:
      return `دور المنصة: ${ownerRoleLabels[input.platformRole ?? ''] ?? input.platformRole}`;
    case AnnouncementAudience.SCHOOL_ALL:
      return 'جميع أعضاء المدرسة';
    case AnnouncementAudience.SCHOOL_ROLE:
      return `دور المدرسة: ${schoolRoleLabels[input.schoolRole ?? ''] ?? input.schoolRole}`;
    case AnnouncementAudience.CLASS_GROUP:
      return 'صف دراسي';
    case AnnouncementAudience.COURSE_RUN:
      return 'مجموعة تدريبية';
    default:
      return 'جمهور محدد';
  }
}

/** Referenced tenants/groups must exist and belong to the named school. */
async function assertReferences(input: AnnouncementAudienceInput) {
  await withSystem(async (tx) => {
    if (input.schoolId) {
      const school = await tx.school.findUnique({
        where: { id: input.schoolId },
        select: { id: true },
      });
      if (!school) throw notFound('المدرسة غير موجودة');
    }
    if (input.classGroupId) {
      const group = await tx.classGroup.findFirst({
        where: { id: input.classGroupId, schoolId: input.schoolId },
        select: { id: true },
      });
      if (!group) throw notFound('الصف غير موجود في هذه المدرسة');
    }
    if (input.courseRunId) {
      const run = await tx.courseRun.findFirst({
        where: { id: input.courseRunId, schoolId: input.schoolId },
        select: { id: true },
      });
      if (!run) throw notFound('المجموعة التدريبية غير موجودة في هذه المدرسة');
    }
  });
}

/** Shared by preview and delivery, so the count always matches what gets sent. */
async function resolveRecipients(input: AudienceRecord): Promise<string[]> {
  const platformRole = input.platformRole ?? undefined;
  const schoolRole = input.schoolRole ?? undefined;
  const schoolId = input.schoolId ?? undefined;
  const classGroupId = input.classGroupId ?? undefined;
  const courseRunId = input.courseRunId ?? undefined;
  const ids = await withSystem(async (tx) => {
    switch (input.audience) {
      case AnnouncementAudience.PLATFORM_ALL:
        return (
          await tx.user.findMany({
            where: { staffDeactivatedAt: null, instructorDeactivatedAt: null },
            select: { id: true },
          })
        ).map((user) => user.id);
      case AnnouncementAudience.PLATFORM_ROLE:
        return (
          await tx.user.findMany({
            where: {
              staffDeactivatedAt: null,
              instructorDeactivatedAt: null,
              OR: [
                { globalRole: platformRole },
                { globalRoles: { some: { role: platformRole } } },
              ],
            },
            select: { id: true },
          })
        ).map((user) => user.id);
      case AnnouncementAudience.SCHOOL_ALL:
        return (
          await tx.schoolMembership.findMany({
            where: { schoolId, status: 'ACTIVE' },
            select: { userId: true },
          })
        ).map((member) => member.userId);
      case AnnouncementAudience.SCHOOL_ROLE:
        return (
          await tx.schoolMembership.findMany({
            where: {
              schoolId,
              status: 'ACTIVE',
              role: schoolRole,
            },
            select: { userId: true },
          })
        ).map((member) => member.userId);
      case AnnouncementAudience.CLASS_GROUP:
        return (
          await tx.schoolMembership.findMany({
            where: {
              schoolId,
              classGroupId,
              status: 'ACTIVE',
            },
            select: { userId: true },
          })
        ).map((member) => member.userId);
      case AnnouncementAudience.COURSE_RUN:
        return (
          await tx.courseRunMember.findMany({
            where: { schoolId, courseRunId },
            select: { studentId: true },
          })
        ).map((member) => member.studentId);
      default:
        return [];
    }
  });
  return [...new Set(ids)];
}

export async function previewAnnouncement(auth: AuthContext | undefined, input: AnnouncementAudienceInput) {
  const scope = announcementScope(auth);
  assertAudienceScope(scope, input);
  await assertReferences(input);
  const ids = await resolveRecipients(input);
  const sample = ids.length
    ? await withSystem((tx) =>
        tx.user.findMany({
          where: { id: { in: ids.slice(0, 5) } },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
      )
    : [];
  return { count: ids.length, sample, audienceLabel: audienceLabel(input) };
}

async function statsFor(ids: string[]): Promise<Map<string, AnnouncementStats>> {
  if (ids.length === 0) return new Map();
  const [delivered, read] = await withSystem((tx) =>
    Promise.all([
      tx.notification.groupBy({
        by: ['announcementId'],
        where: { announcementId: { in: ids } },
        _count: { _all: true },
      }),
      tx.notification.groupBy({
        by: ['announcementId'],
        where: { announcementId: { in: ids }, readAt: { not: null } },
        _count: { _all: true },
      }),
    ]),
  );
  const readCounts = new Map(read.map((row) => [row.announcementId, row._count._all]));
  return new Map(
    delivered.map((row) => {
      const id = row.announcementId as string;
      const readCount = readCounts.get(id) ?? 0;
      const total = row._count._all;
      return [
        id,
        {
          delivered: total,
          read: readCount,
          unread: total - readCount,
          readRate: total ? Math.round((readCount / total) * 100) : 0,
        },
      ];
    }),
  );
}

function toDto(row: Announcement, stats: AnnouncementStats | undefined): AnnouncementDto {
  return {
    ...row,
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    sentAt: row.sentAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    stats: stats ?? { delivered: 0, read: 0, unread: 0, readRate: 0 },
  };
}

async function getDto(row: Announcement): Promise<AnnouncementDto> {
  const stats = await statsFor([row.id]);
  return toDto(row, stats.get(row.id));
}

async function findForScope(id: string, scope: AnnouncementScope): Promise<Announcement> {
  const row = await withSystem((tx) => tx.announcement.findUnique({ where: { id } }));
  if (!row) throw notFound('الإعلان غير موجود');
  if (!scope.isOwner && row.schoolId !== scope.schoolId) {
    throw forbidden('لا توجد صلاحية على هذا الإعلان');
  }
  return row;
}

/** Creates the canonical row, then delivers immediately or lets the scheduler claim it. */
export async function createAnnouncement(
  auth: AuthContext,
  input: CreateAnnouncementInput,
): Promise<AnnouncementDto> {
  const scope = announcementScope(auth);
  assertAudienceScope(scope, input);
  const now = new Date();
  if (input.scheduledAt && input.scheduledAt <= now) {
    throw badRequest('موعد الإرسال يجب أن يكون في المستقبل');
  }
  await assertReferences(input);

  const row = await withSystem(async (tx) => {
    const author = await tx.user.findUniqueOrThrow({
      where: { id: auth.userId },
      select: { name: true },
    });
    const created = await tx.announcement.create({
      data: {
        authorId: auth.userId,
        authorName: author.name.slice(0, 150),
        schoolId: input.schoolId,
        title: input.title,
        body: input.body,
        audience: input.audience,
        platformRole: input.platformRole,
        schoolRole: input.schoolRole,
        classGroupId: input.classGroupId,
        courseRunId: input.courseRunId,
        audienceLabel: audienceLabel(input),
        status: input.scheduledAt ? AnnouncementStatus.SCHEDULED : AnnouncementStatus.SENDING,
        scheduledAt: input.scheduledAt,
      },
    });
    await writeAudit(tx, {
      actorId: auth.userId,
      action: 'ANNOUNCEMENT_CREATED',
      targetType: 'Announcement',
      targetId: created.id,
      schoolId: created.schoolId ?? undefined,
      metadata: {
        audience: created.audience,
        scheduled: Boolean(input.scheduledAt),
      },
    });
    return created;
  });

  if (!input.scheduledAt) {
    await deliverAnnouncement(row.id).catch((error) =>
      logger.warn({ err: error, announcementId: row.id }, 'Immediate announcement delivery failed'),
    );
    const delivered = await withSystem((tx) =>
      tx.announcement.findUniqueOrThrow({ where: { id: row.id } }),
    );
    return getDto(delivered);
  }
  return getDto(row);
}

/** Idempotent fanout: the stable dedupe key prevents duplicate receipts on retry. */
export async function deliverAnnouncement(id: string): Promise<number> {
  const row = await withSystem((tx) => tx.announcement.findUniqueOrThrow({ where: { id } }));
  if (row.status === AnnouncementStatus.CANCELLED) return 0;

  const recipients = await resolveRecipients(row);
  const receipts = await notifyUsers(recipients, {
    type: NotificationType.MESSAGE_NEW,
    category: NotificationCategory.MESSAGE,
    title: row.title,
    body: row.body,
    payload: { announcementId: row.id, route: { tab: 'announcements', announcementId: row.id } },
    schoolId: row.schoolId ?? undefined,
    dedupeKey: `announcement:${row.id}`,
    announcementId: row.id,
  });

  await withSystem(async (tx) => {
    await tx.announcement.update({
      where: { id },
      data: { status: AnnouncementStatus.SENT, sentAt: row.sentAt ?? new Date() },
    });
    await writeAudit(tx, {
      actorId: row.authorId,
      action: 'ANNOUNCEMENT_SENT',
      targetType: 'Announcement',
      targetId: row.id,
      schoolId: row.schoolId ?? undefined,
      metadata: { recipients: receipts.length },
    });
  });
  return receipts.length;
}

export async function listAnnouncements(
  auth: AuthContext | undefined,
  query: AnnouncementFilter,
  paging: Pagination,
) {
  const scope = announcementScope(auth);
  const schoolId = scope.isOwner ? query.schoolId : scope.schoolId;
  const { rows, total } = await withSystem(async (tx) => {
    const where = {
      schoolId: schoolId ?? undefined,
      status: query.status ?? undefined,
    };
    const [rows, total] = await Promise.all([
      tx.announcement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageSkipTake(paging),
      }),
      tx.announcement.count({ where }),
    ]);
    return { rows, total };
  });
  const stats = await statsFor(rows.map((row) => row.id));
  return paginate(
    rows.map((row) => toDto(row, stats.get(row.id))),
    total,
    paging,
  );
}

export async function getAnnouncement(auth: AuthContext | undefined, id: string) {
  const scope = announcementScope(auth);
  return getDto(await findForScope(id, scope));
}

/** Recipient-only full message: the notification receipt is the access grant. */
export async function getAnnouncementMessage(
  auth: AuthContext,
  id: string,
): Promise<AnnouncementMessage> {
  const receipt = await withDb({ userId: auth.userId }, (tx) =>
    tx.notification.findFirst({ where: { announcementId: id }, select: { id: true } }),
  );
  if (!receipt) throw notFound('الإعلان غير موجود');
  const row = await withSystem((tx) =>
    tx.announcement.findUnique({
      where: { id },
      select: { id: true, title: true, body: true, sentAt: true },
    }),
  );
  if (!row) throw notFound('الإعلان غير موجود');
  return { ...row, sentAt: row.sentAt?.toISOString() ?? null };
}

export async function updateAnnouncement(
  auth: AuthContext,
  id: string,
  input: CreateAnnouncementInput,
): Promise<AnnouncementDto> {
  const scope = announcementScope(auth);
  assertAudienceScope(scope, input);
  const existing = await findForScope(id, scope);
  if (existing.status !== AnnouncementStatus.SCHEDULED) {
    throw conflict('يمكن تعديل الإعلان المجدول فقط قبل إرساله');
  }
  if (!input.scheduledAt) {
    throw badRequest('الإعلان المجدول يحتاج موعداً عند التعديل');
  }
  if (input.scheduledAt <= new Date()) {
    throw badRequest('موعد الإرسال يجب أن يكون في المستقبل');
  }
  await assertReferences(input);

  const updated = await withSystem(async (tx) => {
    // Omitted audience fields must be cleared, not left at their previous values.
    const claimed = await tx.announcement.updateMany({
      where: { id, status: AnnouncementStatus.SCHEDULED },
      data: {
        schoolId: input.schoolId ?? null,
        title: input.title,
        body: input.body,
        audience: input.audience,
        platformRole: input.platformRole ?? null,
        schoolRole: input.schoolRole ?? null,
        classGroupId: input.classGroupId ?? null,
        courseRunId: input.courseRunId ?? null,
        audienceLabel: audienceLabel(input),
        scheduledAt: input.scheduledAt,
      },
    });
    if (claimed.count !== 1) throw conflict('تم إرسال الإعلان أو إلغاؤه أثناء التعديل');
    const row = await tx.announcement.findUniqueOrThrow({ where: { id } });
    await writeAudit(tx, {
      actorId: auth.userId,
      action: 'ANNOUNCEMENT_UPDATED',
      targetType: 'Announcement',
      targetId: id,
      schoolId: row.schoolId ?? undefined,
      metadata: { fromStatus: existing.status, toStatus: row.status },
    });
    return row;
  });
  return getDto(updated);
}

export async function cancelAnnouncement(auth: AuthContext, id: string): Promise<AnnouncementDto> {
  const scope = announcementScope(auth);
  const existing = await findForScope(id, scope);
  if (existing.status !== AnnouncementStatus.SCHEDULED) {
    throw conflict('يمكن إلغاء الإعلان المجدول فقط قبل إرساله');
  }
  const updated = await withSystem(async (tx) => {
    const claimed = await tx.announcement.updateMany({
      where: { id, status: AnnouncementStatus.SCHEDULED },
      data: { status: AnnouncementStatus.CANCELLED, cancelledAt: new Date() },
    });
    if (claimed.count !== 1) throw conflict('تم إرسال الإعلان أو إلغاؤه بالفعل');
    await writeAudit(tx, {
      actorId: auth.userId,
      action: 'ANNOUNCEMENT_CANCELLED',
      targetType: 'Announcement',
      targetId: id,
      schoolId: existing.schoolId ?? undefined,
      metadata: { fromStatus: existing.status },
    });
    return tx.announcement.findUniqueOrThrow({ where: { id } });
  });
  return getDto(updated);
}

export async function deleteAnnouncement(auth: AuthContext, id: string): Promise<void> {
  const scope = announcementScope(auth);
  const existing = await findForScope(id, scope);
  if (
    existing.status !== AnnouncementStatus.SCHEDULED &&
    existing.status !== AnnouncementStatus.CANCELLED
  ) {
    throw conflict('لا يمكن حذف إعلان تم إرساله أو هو قيد الإرسال');
  }
  await withSystem(async (tx) => {
    const claimed = await tx.announcement.deleteMany({
      where: { id, status: { in: [AnnouncementStatus.SCHEDULED, AnnouncementStatus.CANCELLED] } },
    });
    if (claimed.count !== 1) throw conflict('تم إرسال الإعلان أثناء الحذف');
    await writeAudit(tx, {
      actorId: auth.userId,
      action: 'ANNOUNCEMENT_DELETED',
      targetType: 'Announcement',
      targetId: id,
      schoolId: existing.schoolId ?? undefined,
      metadata: { fromStatus: existing.status },
    });
  });
}

export type { AnnouncementDto, AnnouncementMessage, AnnouncementStats };
