import { GlobalRole } from '@prisma/client';
import { effectiveGlobalRoles, type RoleHolder } from './roles.js';

/** Static, code-level permissions. No permission tables or runtime RBAC engine. */
export const PLATFORM_PERMISSIONS = [
  'STAFF_READ',
  'STAFF_CREATE',
  'STAFF_UPDATE',
  'STAFF_DEACTIVATE',
  'SCHOOL_MANAGE',
  'FINANCE_MANAGE',
  'INDIVIDUALS_READ',
  'INDIVIDUALS_MANAGE',
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

const OPERATIONS_MANAGEMENT: PlatformPermission[] = [
  'STAFF_READ',
  'STAFF_CREATE',
  'STAFF_UPDATE',
  'STAFF_DEACTIVATE',
  'SCHOOL_MANAGE',
  'INDIVIDUALS_READ',
];

const FINANCE_MANAGEMENT: PlatformPermission[] = [
  'FINANCE_MANAGE',
  'INDIVIDUALS_READ',
  'INDIVIDUALS_MANAGE',
];

/**
 * Deny by default: a role missing from this map has no permissions. Do not add
 * permission tables or a runtime RBAC engine; every grant lives here.
 */
const ROLE_PERMISSIONS: Record<GlobalRole, readonly PlatformPermission[]> = {
  [GlobalRole.PLATFORM_OWNER]: PLATFORM_PERMISSIONS,
  [GlobalRole.PLATFORM_OPERATIONS]: OPERATIONS_MANAGEMENT,
  [GlobalRole.PLATFORM_CONTENT_MANAGER]: [],
  [GlobalRole.PLATFORM_FINANCE]: FINANCE_MANAGEMENT,
  [GlobalRole.PLATFORM_INSTRUCTOR]: [],
  [GlobalRole.NONE]: [],
};

export function permissionsForRoles(roles: readonly GlobalRole[] | null | undefined): PlatformPermission[] {
  const granted = new Set<PlatformPermission>();
  for (const role of roles ?? []) {
    for (const permission of ROLE_PERMISSIONS[role] ?? []) granted.add(permission);
  }
  return PLATFORM_PERMISSIONS.filter((permission) => granted.has(permission));
}

export function hasPlatformPermission(holder: RoleHolder, permission: PlatformPermission): boolean {
  return permissionsForRoles(effectiveGlobalRoles(holder)).includes(permission);
}
