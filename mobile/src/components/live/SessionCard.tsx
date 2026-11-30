import type { LiveSession } from '../../api/types';
import { SessionCardFooter, SessionCardView } from '../schedule/SessionCardView';
import { canManageSession } from '../schedule/sessionModel';
import { useAuth } from '../../auth/AuthProvider';
import { SessionActions } from './SessionActions';

/**
 * Thin compatibility wrapper: the live tab now renders the same card as the
 * timetable instead of maintaining a second, divergent layout.
 */
export function SessionCard({
  session,
  canManage: canManageProp,
  now = Date.now(),
  onChangeStatus,
  onJoin,
}: {
  session: LiveSession;
  canManage?: boolean;
  now?: number;
  onChangeStatus: (session: LiveSession, action: 'start' | 'end') => void;
  onJoin: (session: LiveSession) => void;
}) {
  const { me } = useAuth();
  const canManage = canManageProp ?? canManageSession(me, session);
  return (
    <SessionCardView
      session={session}
      footer={<SessionCardFooter session={session} />}
      actions={
        <SessionActions
          session={session}
          now={now}
          canManage={canManage}
          onChangeStatus={onChangeStatus}
          onJoin={onJoin}
        />
      }
    />
  );
}
