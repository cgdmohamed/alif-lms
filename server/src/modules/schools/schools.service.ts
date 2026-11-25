import { Prisma } from '@prisma/client';
import { withSystem } from '../../db.js';
import { conflict, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import { notifySchoolUpdated } from '../notifications/notification.events.js';
import type { CreateSchoolInput, UpdateSchoolInput } from './schools.schemas.js';

export async function createSchool(input: CreateSchoolInput, actorId: string) {
  return withSystem(async (tx) => {
    const school = await tx.school.create({
      data: {
        name: input.name,
        code: input.code.toUpperCase(),
        vatNumber: input.vatNumber,
        address: input.address,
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
      data.vatNumber = input.vatNumber || null;
      changedFields.push('vatNumber');
    }
    if (input.address !== undefined) {
      data.address = input.address || null;
      changedFields.push('address');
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
