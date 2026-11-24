import type { GlobalRole, MembershipRole } from '@prisma/client';

export type AuthContext = {
  userId: string;
  globalRole: GlobalRole;
  schoolId?: string;
  schoolRole?: MembershipRole;
  /** Identifies the refresh-token row backing the current access token. */
  sessionId?: string;
};

export type AccessTokenPayload = AuthContext & {
  type: 'access';
};
