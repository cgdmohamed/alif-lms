import type { GlobalRole, MembershipRole } from '@prisma/client';

export type AuthContext = {
  userId: string;
  globalRole: GlobalRole;
  /** Predefined roles from UserRole links. Older tokens may omit this field. */
  globalRoles?: GlobalRole[];
  schoolId?: string;
  schoolRole?: MembershipRole;
  /** Identifies the refresh-token row backing the current access token. */
  sessionId?: string;
};

export type AccessTokenPayload = AuthContext & {
  type: 'access';
};
