import { GlobalRole, Prisma } from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import { conflict, forbidden, notFound } from '../../utils/http-error.js';
import { paginate, pageSkipTake, type Paginated } from '../../utils/pagination.js';
import { effectiveGlobalRoles, normalizeGlobalRoles, primaryGlobalRole } from '../../utils/roles.js';
import { hashPassword } from '../../utils/password.js';
import { realtime } from '../realtime/realtime.js';
import type { CreateStaffInput, ListStaffQuery, UpdateStaffInput } from './staff.schemas.js';

const staffSelect = Prisma.validator<Prisma.UserSelect>()({
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  globalRole: true,
  staffDeactivatedAt: true,
  createdAt: true,
  updatedAt: true,
  globalRoles: { select: { role: true }, orderBy: { createdAt: 'asc' } },
});

type StaffRow = Prisma.UserGetPayload<{ select: typeof staffSelect }>;

export type StaffDto = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  globalRole: GlobalRole;
  globalRoles: GlobalRole[];
  active: boolean;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function toDto(user: StaffRow): StaffDto {
  const roles = normalizeGlobalRoles(user.globalRoles.map((link) => link.role));
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    globalRole: user.globalRole,
    globalRoles: roles,
    active: user.staffDeactivatedAt === null && roles.length > 0,
    deactivatedAt: user.staffDeactivatedAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

async function revokeSessions(
  tx: Tx,
  userId: string,
  keepSessionId?: string,
): Promise<string[]> {
  const sessions = await tx.refreshToken.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
    },
    select: { id: true },
  });
  if (sessions.length === 0) return [];
  await tx.refreshToken.updateMany({
    where: { id: { in: sessions.map((session) => session.id) } },
    data: { revokedAt: new Date() },
  });
  return sessions.map((session) => session.id);
}

function closeSessions(sessionIds: string[]): void {
  for (const sessionId of sessionIds) realtime.closeSession(sessionId);
}

function isOwner(actor: AuthContext): boolean {
  return effectiveGlobalRoles(actor).includes(GlobalRole.PLATFORM_OWNER);
}

function sameRoles(current: readonly GlobalRole[], next: readonly GlobalRole[]): boolean {
  return current.length === next.length && current.every((role) => next.includes(role));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export async function listStaff(query: ListStaffQuery): Promise<Paginated<StaffDto>> {
  const conditions: Prisma.UserWhereInput[] = [];
  if (query.q) {
    conditions.push({
      OR: [
        { name: { contains: query.q, mode: 'insensitive' } },
        { email: { contains: query.q, mode: 'insensitive' } },
      ],
    });
  }
  if (query.status === 'INACTIVE') {
    conditions.push({ staffDeactivatedAt: { not: null } });
  } else if (query.status === 'ACTIVE') {
    conditions.push({ globalRoles: { some: query.role ? { role: query.role } : {} } });
  } else if (query.role) {
    conditions.push({ globalRoles: { some: { role: query.role } } });
  } else {
    // Include deactivated staff even though their role links were cleared.
    conditions.push({
      OR: [{ globalRoles: { some: {} } }, { staffDeactivatedAt: { not: null } }],
    });
  }

  const where: Prisma.UserWhereInput = { AND: conditions };
  return withSystem(async (tx) => {
    const [users, total] = await Promise.all([
      tx.user.findMany({
        where,
        select: staffSelect,
        orderBy: [{ createdAt: 'desc' }, { email: 'asc' }],
        ...pageSkipTake(query),
      }),
      tx.user.count({ where }),
    ]);
    return paginate(users.map(toDto), total, query);
  });
}

/**
 * Shared with instructor creation so a new instructor is written with its
 * context in the same transaction as the staff user and role link.
 */
export async function createStaffInTx(
  tx: Tx,
  input: CreateStaffInput,
  actor: AuthContext,
): Promise<StaffRow> {
  if (input.roles.includes(GlobalRole.PLATFORM_OWNER) && !isOwner(actor)) {
    throw forbidden('فقط مدير المنصة يمكنه إسناد دور المالك');
  }
  const email = input.email.toLowerCase();
  const roles = normalizeGlobalRoles(input.roles);

  if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
    throw conflict('الإيميل مستخدم بالفعل');
  }
  try {
    const created = await tx.user.create({
      data: {
        email,
        name: input.name,
        passwordHash: await hashPassword(input.password),
        globalRole: primaryGlobalRole(roles),
        globalRoles: { create: roles.map((role) => ({ role })) },
      },
      select: staffSelect,
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: 'STAFF_CREATED',
      targetType: 'User',
      targetId: created.id,
      metadata: { roles },
    });
    return created;
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('الإيميل مستخدم بالفعل');
    throw error;
  }
}

export async function createStaff(input: CreateStaffInput, actor: AuthContext): Promise<StaffDto> {
  const user = await withSystem((tx) => createStaffInTx(tx, input, actor));
  return toDto(user);
}

export async function updateStaff(
  userId: string,
  input: UpdateStaffInput,
  actor: AuthContext,
): Promise<StaffDto & { sessionsEnded: number }> {
  const result = await withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: staffSelect });
    if (!user) throw notFound('عضو الفريق غير موجود');

    const currentRoles = normalizeGlobalRoles(user.globalRoles.map((link) => link.role));
    const nextRoles = input.roles ? normalizeGlobalRoles(input.roles) : currentRoles;
    const rolesChanged = input.roles !== undefined && !sameRoles(currentRoles, nextRoles);
    const email = input.email?.toLowerCase();
    const targetIsOwner = [...currentRoles, ...nextRoles].includes(GlobalRole.PLATFORM_OWNER);
    const credentialsChanged = email !== undefined || input.password !== undefined;

    if (!isOwner(actor) && targetIsOwner) {
      if (rolesChanged) {
        throw forbidden('فقط مدير المنصة يمكنه تغيير دور المالك');
      }
      // Email and password are login credentials: either change would hand the
      // owner account to the actor, who could then log in as platform owner.
      if (credentialsChanged) {
        throw forbidden('فقط مدير المنصة يمكنه تغيير بيانات دخول مدير المنصة');
      }
    }
    if (
      rolesChanged &&
      user.id === actor.userId &&
      currentRoles.includes(GlobalRole.PLATFORM_OWNER) &&
      !nextRoles.includes(GlobalRole.PLATFORM_OWNER)
    ) {
      throw conflict('لا يمكنك إزالة دور المالك عن نفسك');
    }

    if (email && email !== user.email) {
      const duplicate = await tx.user.findUnique({ where: { email }, select: { id: true } });
      if (duplicate && duplicate.id !== user.id) throw conflict('الإيميل مستخدم بالفعل');
    }

    const fields: string[] = [];
    if (input.name !== undefined) fields.push('name');
    if (email !== undefined) fields.push('email');
    if (input.password !== undefined) fields.push('password');
    if (input.roles !== undefined) fields.push('roles');

    const keepSessionId = user.id === actor.userId ? actor.sessionId : undefined;
    const shouldRevoke = email !== undefined || input.password !== undefined || rolesChanged;
    const revokedSessions = shouldRevoke
      ? await revokeSessions(tx, user.id, keepSessionId)
      : [];

    try {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(email !== undefined ? { email } : {}),
          ...(input.password !== undefined ? { passwordHash: await hashPassword(input.password) } : {}),
          ...(input.roles !== undefined
            ? {
                globalRole: primaryGlobalRole(nextRoles),
                staffDeactivatedAt: null,
                // Role reassignment starts a new staff identity; prior instructor
                // evidence lives in AuditLog, not on a reactivated account.
                instructorDeactivatedAt: null,
                globalRoles: {
                  deleteMany: {},
                  create: nextRoles.map((role) => ({ role })),
                },
              }
            : {}),
        },
        select: staffSelect,
      });

      if (fields.length > 0) {
        await writeAudit(tx, {
          actorId: actor.userId,
          action: 'STAFF_UPDATED',
          targetType: 'User',
          targetId: user.id,
          metadata: { fields, sessionsEnded: revokedSessions.length },
        });
      }
      if (rolesChanged) {
        await writeAudit(tx, {
          actorId: actor.userId,
          action: 'STAFF_ROLES_CHANGED',
          targetType: 'User',
          targetId: user.id,
          metadata: { from: currentRoles, to: nextRoles },
        });
      }
      return { updated, revokedSessions };
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict('الإيميل مستخدم بالفعل');
      throw error;
    }
  });

  closeSessions(result.revokedSessions);
  return { ...toDto(result.updated), sessionsEnded: result.revokedSessions.length };
}

export async function deactivateStaff(
  userId: string,
  actor: AuthContext,
): Promise<StaffDto & { revokedSessions: number }> {
  if (userId === actor.userId) throw conflict('لا يمكنك إلغاء تنشيط حسابك');

  const result = await withSystem(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: staffSelect });
    if (!user) throw notFound('عضو الفريق غير موجود');
    const roles = normalizeGlobalRoles(user.globalRoles.map((link) => link.role));
    if (roles.includes(GlobalRole.PLATFORM_OWNER)) {
      throw forbidden('لا يمكن إلغاء تنشيط مدير المنصة');
    }
    if (user.staffDeactivatedAt && roles.length === 0) {
      return { updated: user, revokedSessions: [] as string[] };
    }

    const revokedSessions = await revokeSessions(tx, user.id);
    const wasInstructor = roles.includes(GlobalRole.PLATFORM_INSTRUCTOR);
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        globalRole: GlobalRole.NONE,
        staffDeactivatedAt: new Date(),
        // Role links are cleared below; keep a durable marker so the instructor
        // directory and 360 guard can still recognise a former instructor.
        ...(wasInstructor ? { instructorDeactivatedAt: new Date() } : {}),
        globalRoles: { deleteMany: {} },
      },
      select: staffSelect,
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: 'STAFF_ROLES_CHANGED',
      targetType: 'User',
      targetId: user.id,
      metadata: { from: roles, to: [] as GlobalRole[], deactivated: true },
    });
    await writeAudit(tx, {
      actorId: actor.userId,
      action: 'STAFF_DEACTIVATED',
      targetType: 'User',
      targetId: user.id,
      metadata: { sessionsEnded: revokedSessions.length },
    });
    return { updated, revokedSessions };
  });

  closeSessions(result.revokedSessions);
  return { ...toDto(result.updated), revokedSessions: result.revokedSessions.length };
}
