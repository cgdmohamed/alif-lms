import { Prisma } from '@prisma/client';
import { withSystem } from '../../db.js';
import { conflict, notFound } from '../../utils/http-error.js';
import { writeAudit } from '../../utils/audit.js';
import { paginate, pageSkipTake, type Pagination } from '../../utils/pagination.js';
import type { CreateSchoolInput } from './schools.schemas.js';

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
