import type { Me, Session } from '../api/types';

/** Single student-role check shared by the shell and profile screen. */
export function isStudentSession(me: Me | null, session: Session | null): boolean {
  return (
    session?.user.schoolRole === 'STUDENT' ||
    Boolean(me?.memberships.some((membership) => membership.role === 'STUDENT'))
  );
}
