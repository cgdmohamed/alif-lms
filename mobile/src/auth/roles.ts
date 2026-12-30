import type { Me, Session } from '../api/types';

/** Single student-role check shared by the shell and profile screen. */
export function isStudentSession(me: Me | null, session: Session | null): boolean {
  return (
    session?.user.schoolRole === 'STUDENT' ||
    Boolean(me?.memberships.some((membership) => membership.role === 'STUDENT'))
  );
}

/** Individual (B2C) learner: consumes through entitlements, never school codes. */
export function isIndividualSession(me: Me | null, session: Session | null): boolean {
  return session?.user.scope === 'individual' || me?.scope === 'individual';
}

/** Any learner (school student or individual) gets the full student tabs. */
export function isLearnerSession(me: Me | null, session: Session | null): boolean {
  return isStudentSession(me, session) || isIndividualSession(me, session);
}
