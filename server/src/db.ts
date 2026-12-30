import { Prisma, PrismaClient, type MembershipRole } from '@prisma/client';
import { env } from './env.js';

export const prisma = new PrismaClient({
  datasources: { db: { url: env.APP_DATABASE_URL } },
  log:
    env.NODE_ENV === 'test'
      ? []
      : env.NODE_ENV === 'development'
        ? ['warn', 'error']
        : ['error'],
});

export type DbContext = {
  userId?: string;
  schoolId?: string;
  schoolRole?: MembershipRole;
  isPlatform?: boolean;
  /** True when schoolId is the direct compatibility tenant (plan D11). */
  isDirect?: boolean;
};

export type Tx = Prisma.TransactionClient;

/**
 * Runs work with an explicit security context.
 * Postgres RLS reads these transaction-local settings, so every query is
 * confined to the caller's tenant unless the caller is a platform actor.
 */
export async function withDb<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_user_id', ${ctx.userId ?? ''}, true)`;
    await tx.$executeRaw`SELECT set_config('app.current_school_id', ${ctx.schoolId ?? ''}, true)`;
    await tx.$executeRaw`SELECT set_config('app.current_school_role', ${ctx.schoolRole ?? ''}, true)`;
    await tx.$executeRaw`SELECT set_config('app.is_platform', ${ctx.isPlatform ? 'on' : 'off'}, true)`;
    // Direct-tenant sessions carry the flag so the RESTRICTIVE ownership
    // policies (plan D11) can confine each learner to their own rows.
    await tx.$executeRaw`SELECT set_config('app.is_direct', ${ctx.isDirect ? 'on' : 'off'}, true)`;
    return fn(tx);
  });
}

/** Full access — only for authentication, seeding and trusted system jobs. */
export function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withDb({ isPlatform: true }, fn);
}

/** Scoped access for a school member. */
export function withSchool<T>(
  schoolId: string,
  userId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return withDb({ schoolId, userId, isPlatform: false }, fn);
}
