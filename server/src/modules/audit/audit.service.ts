import { Prisma } from '@prisma/client';
import { withSystem } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { forbidden } from '../../utils/http-error.js';
import { paginate, pageSkipTake, type Paginated } from '../../utils/pagination.js';
import type { AuditLogQuery } from './audit.schemas.js';

/** Only non-sensitive audit metadata is exposed; everything else is dropped. */
const PUBLIC_METADATA_KEYS = new Set([
  'from',
  'to',
  'reason',
  'role',
  'roles',
  'status',
  'action',
  'count',
  'created',
  'failed',
  'updated',
  'deleted',
  'itemCount',
  'discountHalalas',
  'discountBasisPoints',
  'discountReason',
  'automatic',
  'recipients',
  'scheduled',
  'audience',
  'method',
  'sessionsEnded',
  'batchId',
  'name',
  'grade',
  'kind',
  'rows',
]);

type PublicMetadataValue = string | number | boolean;

export type AuditLogDto = {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  /** Staff/student actor; null on customer-actor commerce events. */
  actorId: string | null;
  /** DirectCustomer actor (unified plan); null on staff events. */
  actorCustomerId: string | null;
  actorName: string;
  schoolId: string | null;
  createdAt: string;
  metadata: Record<string, PublicMetadataValue>;
};

function publicMetadata(value: Prisma.JsonValue | null): Record<string, PublicMetadataValue> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const output: Record<string, PublicMetadataValue> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!PUBLIC_METADATA_KEYS.has(key)) continue;
    if (typeof entry === 'string') output[key] = entry.slice(0, 200);
    else if (typeof entry === 'number' && Number.isFinite(entry)) output[key] = entry;
    else if (typeof entry === 'boolean') output[key] = entry;
  }
  return output;
}

export async function listAuditLogs(
  auth: AuthContext,
  query: AuditLogQuery,
): Promise<Paginated<AuditLogDto>> {
  const isOwner = auth.globalRole === 'PLATFORM_OWNER';
  const isSchoolAdmin = Boolean(auth.schoolId && auth.schoolRole === 'SCHOOL_ADMIN');
  if (!isOwner && !isSchoolAdmin) {
    throw forbidden('سجل التدقيق متاح لمدير المنصة وأدمن المدرسة فقط');
  }
  if (!isOwner && query.schoolId && query.schoolId !== auth.schoolId) {
    throw forbidden('لا يمكنك الاطلاع على سجل مدرسة أخرى');
  }
  const schoolId = isOwner ? query.schoolId : auth.schoolId;
  const where: Prisma.AuditLogWhereInput = {
    ...(schoolId ? { schoolId } : {}),
    ...(query.from || query.to
      ? {
          createdAt: {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lte: new Date(query.to) } : {}),
          },
        }
      : {}),
    ...(query.actorId ? { actorId: query.actorId } : {}),
    ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
    ...(query.targetType ? { targetType: query.targetType } : {}),
    ...(query.targetId ? { targetId: query.targetId } : {}),
  };

  return withSystem(async (tx) => {
    const [rows, total] = await Promise.all([
      tx.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageSkipTake(query),
        select: {
          id: true,
          action: true,
          targetType: true,
          targetId: true,
          actorId: true,
          actorCustomerId: true,
          schoolId: true,
          createdAt: true,
          metadata: true,
        },
      }),
      tx.auditLog.count({ where }),
    ]);
    const actorIds = [
      ...new Set(rows.map((row) => row.actorId).filter((id): id is string => Boolean(id))),
    ];
    const customerActorIds = [
      ...new Set(rows.map((row) => row.actorCustomerId).filter((id): id is string => Boolean(id))),
    ];
    const [actors, customerActors] = await Promise.all([
      actorIds.length
        ? tx.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
      customerActorIds.length
        ? tx.directCustomer.findMany({
            where: { id: { in: customerActorIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
    ]);
    const names = new Map(actors.map((actor) => [actor.id, actor.name]));
    const customerNames = new Map(customerActors.map((actor) => [actor.id, actor.name]));
    return paginate(
      rows.map((row) => ({
        id: row.id,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        actorId: row.actorId,
        actorCustomerId: row.actorCustomerId,
        actorName: row.actorId
          ? names.get(row.actorId) ?? 'مستخدم'
          : row.actorCustomerId
            ? customerNames.get(row.actorCustomerId) ?? 'عميل'
            : 'النظام',
        schoolId: row.schoolId,
        createdAt: row.createdAt.toISOString(),
        metadata: publicMetadata(row.metadata),
      })),
      total,
      query,
    );
  });
}
