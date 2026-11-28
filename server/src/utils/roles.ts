import { GlobalRole } from '@prisma/client';

/** `NONE` is a placeholder on User, never an assignable staff role. */
export const ASSIGNABLE_GLOBAL_ROLES: GlobalRole[] = [
  GlobalRole.PLATFORM_OWNER,
  GlobalRole.PLATFORM_OPERATIONS,
  GlobalRole.PLATFORM_CONTENT_MANAGER,
  GlobalRole.PLATFORM_FINANCE,
  GlobalRole.PLATFORM_INSTRUCTOR,
];

/** Used to keep the legacy scalar `User.globalRole` meaningful. */
const ROLE_PRIORITY: Record<GlobalRole, number> = {
  [GlobalRole.PLATFORM_OWNER]: 50,
  [GlobalRole.PLATFORM_OPERATIONS]: 40,
  [GlobalRole.PLATFORM_CONTENT_MANAGER]: 30,
  [GlobalRole.PLATFORM_FINANCE]: 20,
  [GlobalRole.PLATFORM_INSTRUCTOR]: 10,
  [GlobalRole.NONE]: 0,
};

export type RoleHolder = {
  globalRole: GlobalRole;
  globalRoles?: readonly GlobalRole[] | null;
};

/** Deduplicates, validates and orders roles by the fixed predefined priority. */
export function normalizeGlobalRoles(roles: readonly GlobalRole[] | null | undefined): GlobalRole[] {
  if (!roles) return [];
  return ASSIGNABLE_GLOBAL_ROLES.filter((role) => roles.includes(role));
}

/** Legacy users without role links still resolve to their scalar role. */
export function effectiveGlobalRoles(holder: RoleHolder): GlobalRole[] {
  const linked = normalizeGlobalRoles(holder.globalRoles);
  if (linked.length > 0) return linked;
  return normalizeGlobalRoles([holder.globalRole]);
}

export function primaryGlobalRole(roles: readonly GlobalRole[]): GlobalRole {
  const normalized = normalizeGlobalRoles(roles);
  if (normalized.length === 0) return GlobalRole.NONE;
  return normalized.reduce((primary, role) =>
    ROLE_PRIORITY[role] > ROLE_PRIORITY[primary] ? role : primary,
  );
}
