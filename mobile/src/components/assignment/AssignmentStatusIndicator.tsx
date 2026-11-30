import { Badge } from '../ui/Badge';
import { statusInfo } from '../../theme/status';
import type { AssignmentState } from './assignmentModel';

const STATUS_BY_STATE: Record<AssignmentState, string> = {
  available: 'AVAILABLE',
  overdue: 'OVERDUE',
  underReview: 'SUBMITTED',
  graded: 'GRADED',
  closed: 'CLOSED',
};

/**
 * Status pill backed by the shared registry. The label/description stay as the
 * deliberate assignment copy; the registry supplies tone and icon.
 */
export function AssignmentStatusIndicator({
  state,
  submissionStatus,
  label,
  description,
}: {
  state: AssignmentState;
  submissionStatus?: 'SUBMITTED' | 'GRADED' | 'RETURNED' | null;
  label: string;
  description?: string;
}) {
  const status = state === 'underReview' && submissionStatus === 'RETURNED'
    ? 'RETURNED'
    : STATUS_BY_STATE[state];
  return (
    <Badge
      status={status}
      label={label}
      accessibilityLabel={description ?? statusInfo(status).description}
    />
  );
}
