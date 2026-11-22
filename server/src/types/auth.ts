import type { GlobalRole, MembershipRole } from '@prisma/client';

export type AuthContext = {
  userId: string;
  globalRole: GlobalRole;
  schoolId?: string;
  schoolRole?: MembershipRole;
};

export type AccessTokenPayload = AuthContext & {
  type: 'access';
};
