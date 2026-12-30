import path from 'node:path';
import { MembershipRole, MembershipStatus, Prisma, SchoolStatus } from '@prisma/client';
import { withSystem } from '../../db.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import { revokeUserSessions } from '../members/members.service.js';
import { notifySchoolUpdated } from '../notifications/notification.events.js';
import { realtime } from '../realtime/realtime.js';
import type {
  CreateSchoolInput,
  CreateSchoolInternalNoteInput,
  ReplaceSchoolAdminInput,
  SetSchoolStatusInput,
  UpdateSchoolInput,
} from './schools.schemas.js';

const orNull = (value: string | undefined) => (value === undefined ? undefined : value || null);

export async function createSchool(input: CreateSchoolInput, actorId: string) {
  return withSystem(async (tx) => {
    const school = await tx.school.create({
      data: {
        name: input.name,
        code: input.code.toUpperCase(),
        vatNumber: input.vatNumber,
        address: input.address,
        contactName: orNull(input.contactName),
        contactPhone: orNull(input.contactPhone),
        contactEmail: orNull(input.contactEmail),
        liveDeliveryMode: input.liveDeliveryMode,
      },
    });

    await writeAudit(tx, {
      actorId,
      action: 'SCHOOL_CREATED',
      targetType: 'School',
      targetId: school.id,
      schoolId: school.id,
      metadata: { liveDeliveryMode: school.liveDeliveryMode },
    });

    return school;
  });
}

/** School admins may edit their own tenant's profile; owners may edit any school. */
export async function updateSchool(schoolId: string, input: UpdateSchoolInput, actorId: string) {
  const changedFields: string[] = [];
  const school = await withSystem(async (tx) => {
    const existing = await tx.school.findUnique({ where: { id: schoolId } });
    if (!existing) throw notFound('المدرسة غير موجودة');

    const data: Prisma.SchoolUpdateInput = {};
    if (input.name !== undefined) {
      data.name = input.name;
      changedFields.push('name');
    }
    if (input.vatNumber !== undefined) {
      data.vatNumber = orNull(input.vatNumber);
      changedFields.push('vatNumber');
    }
    if (input.address !== undefined) {
      data.address = orNull(input.address);
      changedFields.push('address');
    }
    if (input.contactName !== undefined) {
      data.contactName = orNull(input.contactName);
      changedFields.push('contactName');
    }
    if (input.contactPhone !== undefined) {
      data.contactPhone = orNull(input.contactPhone);
      changedFields.push('contactPhone');
    }
    if (input.contactEmail !== undefined) {
      data.contactEmail = orNull(input.contactEmail);
      changedFields.push('contactEmail');
    }
    if (input.liveDeliveryMode !== undefined) {
      data.liveDeliveryMode = input.liveDeliveryMode;
      changedFields.push('liveDeliveryMode');
    }

    const school = await tx.school.update({ where: { id: schoolId }, data });
    await writeAudit(tx, {
      actorId,
      action: 'SCHOOL_UPDATED',
      targetType: 'School',
      targetId: schoolId,
      schoolId,
      metadata: { fields: changedFields },
    });
    return school;
  });
  if (changedFields.length > 0) {
    await notifySchoolUpdated(schoolId, changedFields, actorId).catch(() => undefined);
  }
  return school;
}

/** Lifecycle changes are audited separately from ordinary profile edits. */
export async function setSchoolStatus(
  schoolId: string,
  input: SetSchoolStatusInput,
  actorId: string,
) {
  const school = await withSystem(async (tx) => {
    const existing = await tx.school.findUnique({ where: { id: schoolId } });
    if (!existing) throw notFound('المدرسة غير موجودة');
    if (existing.status === input.status) {
      throw conflict('المدرسة على هذه الحالة بالفعل');
    }
    if (existing.status === SchoolStatus.CLOSED) {
      throw conflict('لا يمكن تغيير حالة مدرسة مغلقة');
    }

    const updated = await tx.school.update({
      where: { id: schoolId },
      data: { status: input.status },
    });
    // Students and teachers are signed out; reactivating lets them sign in again.
    const sessions: string[] = [];
    if (input.status !== SchoolStatus.ACTIVE) {
      const shutOut = await tx.schoolMembership.findMany({
        where: { schoolId, role: { not: MembershipRole.SCHOOL_ADMIN }, user: { globalRole: 'NONE' } },
        select: { userId: true },
      });
      for (const { userId } of shutOut) sessions.push(...(await revokeUserSessions(tx, userId)));
    }
    await writeAudit(tx, {
      actorId,
      action: 'SCHOOL_STATUS_CHANGED',
      targetType: 'School',
      targetId: schoolId,
      schoolId,
      metadata: { from: existing.status, to: input.status, reason: input.reason, sessionsEnded: sessions.length },
    });
    return { updated, sessions };
  });
  for (const sessionId of school.sessions) realtime.closeSession(sessionId);
  await notifySchoolUpdated(schoolId, ['status'], actorId).catch(() => undefined);
  return school.updated;
}

export function listSchools(paging: Pagination) {
  return withSystem(async (tx) => {
    const [rows, total] = await Promise.all([
      tx.school.findMany({
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: {
              memberships: true,
              licenses: true,
              invoices: true,
            },
          },
        },
      }),
      tx.school.count(),
    ]);
    return paginate(rows, total, paging);
  });
}

export async function getSchool(id: string) {
  return withSystem(async (tx) => {
    const school = await tx.school.findUnique({
      where: { id },
      include: {
        classes: { orderBy: { name: 'asc' } },
        _count: { select: { memberships: true, licenses: true, invoices: true } },
      },
    });
    if (!school) throw notFound('المدرسة غير موجودة');
    return school;
  });
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

// ------------------------------ Documents ----------------------------------

export type SchoolDocumentFile = {
  key: string;
  name: string;
  mimeType?: string | null;
  sizeBytes: number;
};

export type PublicSchoolDocument = {
  id: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: Date;
};

const documentFields = {
  id: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
} as const;

function toPublicDocument(document: PublicSchoolDocument): PublicSchoolDocument {
  return {
    id: document.id,
    fileName: document.fileName,
    mimeType: document.mimeType,
    sizeBytes: document.sizeBytes,
    createdAt: document.createdAt,
  };
}

/** Called before multer writes a file so a bad school cannot leave an orphan. */
export async function requireSchoolForDocument(schoolId: string) {
  await withSystem(async (tx) => {
    const school = await tx.school.findUnique({
      where: { id: schoolId },
      select: { id: true },
    });
    if (!school) throw notFound('المدرسة غير موجودة');
  });
}

export function listSchoolDocuments(schoolId: string, paging: Pagination) {
  return withSystem(async (tx) => {
    const [rows, total] = await Promise.all([
      tx.schoolDocument.findMany({
        where: { schoolId },
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        select: documentFields,
      }),
      tx.schoolDocument.count({ where: { schoolId } }),
    ]);
    return paginate(rows.map(toPublicDocument), total, paging);
  });
}

export async function createSchoolDocument(
  schoolId: string,
  file: SchoolDocumentFile,
  actorId: string,
): Promise<PublicSchoolDocument> {
  return withSystem(async (tx) => {
    const school = await tx.school.findUnique({
      where: { id: schoolId },
      select: { id: true },
    });
    if (!school) throw notFound('المدرسة غير موجودة');
    const document = await tx.schoolDocument.create({
      data: {
        schoolId,
        fileName: path.basename(file.name),
        fileKey: file.key,
        mimeType: file.mimeType ?? null,
        sizeBytes: file.sizeBytes,
      },
      select: documentFields,
    });
    await writeAudit(tx, {
      actorId,
      action: 'SCHOOL_DOCUMENT_ADDED',
      targetType: 'SchoolDocument',
      targetId: document.id,
      schoolId,
      metadata: { fileName: document.fileName },
    });
    return toPublicDocument(document);
  });
}

/** Returns the private key only to the route that removes the file from disk. */
export async function deleteSchoolDocument(schoolId: string, documentId: string, actorId: string) {
  return withSystem(async (tx) => {
    const document = await tx.schoolDocument.findFirst({
      where: { id: documentId, schoolId },
      select: { id: true, fileKey: true },
    });
    if (!document) throw notFound('المرفق غير موجود');
    await tx.schoolDocument.delete({ where: { id: document.id } });
    await writeAudit(tx, {
      actorId,
      action: 'SCHOOL_DOCUMENT_REMOVED',
      targetType: 'SchoolDocument',
      targetId: document.id,
      schoolId,
    });
    return document;
  });
}

/** Authenticated download by id; the storage key never appears in a URL or response. */
export async function getSchoolDocumentFile(schoolId: string, documentId: string) {
  return withSystem(async (tx) => {
    const document = await tx.schoolDocument.findFirst({
      where: { id: documentId, schoolId },
      select: { fileKey: true, fileName: true },
    });
    if (!document) throw notFound('المرفق غير موجود');
    return { key: document.fileKey, name: document.fileName };
  });
}

// --------------------------- Internal notes ---------------------------------

export async function listSchoolInternalNotes(schoolId: string, paging: Pagination) {
  return withSystem(async (tx) => {
    const [rows, total] = await Promise.all([
      tx.schoolInternalNote.findMany({
        where: { schoolId },
        ...pageSkipTake(paging),
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          body: true,
          createdAt: true,
          author: { select: { id: true, name: true } },
        },
      }),
      tx.schoolInternalNote.count({ where: { schoolId } }),
    ]);
    return paginate(
      rows.map((note) => ({
        id: note.id,
        body: note.body,
        createdAt: note.createdAt,
        authorId: note.author.id,
        authorName: note.author.name,
      })),
      total,
      paging,
    );
  });
}

export async function createSchoolInternalNote(
  schoolId: string,
  input: CreateSchoolInternalNoteInput,
  actorId: string,
) {
  return withSystem(async (tx) => {
    const school = await tx.school.findUnique({
      where: { id: schoolId },
      select: { id: true },
    });
    if (!school) throw notFound('المدرسة غير موجودة');
    const note = await tx.schoolInternalNote.create({
      data: { schoolId, authorId: actorId, body: input.body },
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: { select: { id: true, name: true } },
      },
    });
    await writeAudit(tx, {
      actorId,
      action: 'SCHOOL_NOTE_ADDED',
      targetType: 'SchoolInternalNote',
      targetId: note.id,
      schoolId,
    });
    return {
      id: note.id,
      body: note.body,
      createdAt: note.createdAt,
      authorId: note.author.id,
      authorName: note.author.name,
    };
  });
}

// ------------------------ Primary admin handover ----------------------------

/** Staff candidates for a handover, readable by platform managers and that school's admin. */
export function listSchoolAdminCandidates(schoolId: string) {
  return withSystem(async (tx) => {
    const school = await tx.school.findUnique({
      where: { id: schoolId },
      select: { primaryAdminMembershipId: true },
    });
    if (!school) throw notFound('المدرسة غير موجودة');

    return tx.schoolMembership.findMany({
      where: {
        schoolId,
        status: MembershipStatus.ACTIVE,
        role: { in: [MembershipRole.SCHOOL_ADMIN, MembershipRole.SCHOOL_TEACHER] },
        ...(school.primaryAdminMembershipId
          ? { id: { not: school.primaryAdminMembershipId } }
          : {}),
      },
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
    });
  });
}

/**
 * Replaces the explicit primary school admin atomically. The outgoing admin is
 * deactivated (their membership and history remain), sessions are revoked, and
 * the incoming active staff member becomes the primary admin.
 */
export async function replacePrimaryAdmin(
  schoolId: string,
  input: ReplaceSchoolAdminInput,
  actorId: string,
) {
  const result = await withSystem(async (tx) => {
    // Same lock as staff deactivation, so the incoming admin cannot be deactivated midway.
    await tx.$queryRaw`SELECT id FROM "School" WHERE id = ${schoolId}::uuid FOR NO KEY UPDATE`;
    const school = await tx.school.findUnique({
      where: { id: schoolId },
      select: { primaryAdminMembershipId: true },
    });
    if (!school) throw notFound('المدرسة غير موجودة');

    const outgoing =
      (school.primaryAdminMembershipId
        ? await tx.schoolMembership.findFirst({
            where: { id: school.primaryAdminMembershipId, schoolId },
            select: { id: true, userId: true },
          })
        : null) ??
      (await tx.schoolMembership.findFirst({
        where: { schoolId, role: MembershipRole.SCHOOL_ADMIN, status: MembershipStatus.ACTIVE },
        select: { id: true, userId: true },
        orderBy: { createdAt: 'asc' },
      }));

    const incoming = await tx.schoolMembership.findFirst({
      where: { id: input.membershipId, schoolId, status: MembershipStatus.ACTIVE },
      select: { id: true, userId: true, role: true },
    });
    if (!incoming) throw notFound('عضو الفريق غير موجود في هذه المدرسة');
    if (incoming.role === MembershipRole.STUDENT) {
      throw badRequest('لا يمكن تعيين طالب كمدير للمدرسة');
    }
    if (outgoing?.id === incoming.id) {
      throw conflict('هذا المستخدم هو مدير المدرسة الحالي');
    }

    if (outgoing) {
      await tx.schoolMembership.update({
        where: { id: outgoing.id },
        data: { status: MembershipStatus.INACTIVE },
      });
    }
    await tx.schoolMembership.update({
      where: { id: incoming.id },
      data: { role: MembershipRole.SCHOOL_ADMIN, status: MembershipStatus.ACTIVE },
    });
    await tx.school.update({
      where: { id: schoolId },
      data: { primaryAdminMembershipId: incoming.id },
    });

    const revoked = outgoing ? await revokeUserSessions(tx, outgoing.userId) : [];
    await writeAudit(tx, {
      actorId,
      action: 'SCHOOL_ADMIN_REPLACED',
      targetType: 'School',
      targetId: schoolId,
      schoolId,
      metadata: {
        fromMembershipId: outgoing?.id ?? null,
        toMembershipId: incoming.id,
        sessionsEnded: revoked.length,
      },
    });
    return {
      schoolId,
      primaryAdminMembershipId: incoming.id,
      previousAdminMembershipId: outgoing?.id ?? null,
      sessionsEnded: revoked.length,
      revokedSessions: revoked,
    };
  });
  for (const sessionId of result.revokedSessions) realtime.closeSession(sessionId);
  const { revokedSessions, ...response } = result;
  return response;
}
