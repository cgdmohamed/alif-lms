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
  /**
   * Present on individual (B2C) learner sessions (modules/individuals);
   * never on staff or school tokens. Customer (buyer) sessions use a
   * completely separate token payload instead (utils/jwt.ts).
   */
  scope?: 'individual';
  /** The learner profile this session acts for (individual sessions only). */
  learnerProfileId?: string;
  /**
   * RUNTIME ONLY — set by requireAuth after re-reading the membership; never
   * signed into tokens (buildContext never copies it). True when this
   * session's school is the direct compatibility tenant (plan D11).
   */
  isDirectTenant?: boolean;
};

/** Buyer (customer) session context; a separate token surface from staff. */
export type CustomerAuthContext = {
  customerId: string;
  /** Identifies the CustomerRefreshToken row backing the access token. */
  sessionId?: string;
};

export type AccessTokenPayload = AuthContext & {
  type: 'access';
};
