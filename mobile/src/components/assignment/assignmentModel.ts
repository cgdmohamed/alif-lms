import type { MyAssignment, MyCourseAssignment } from '../../api/types';
import { formatScheduleDateTime } from '../../api/schedule';
import type { IconName } from '../icons';
import type { StatusTone } from '../../theme/status';

export type AssignmentState = 'available' | 'overdue' | 'underReview' | 'graded' | 'closed';
export type AssignmentFilter = 'all' | 'inProgress' | 'graded';

export type AssignmentItem = {
  key: string;
  courseId: string;
  /** Present for course lesson assignments; school assignments link only to the course. */
  lessonId?: string;
  title: string;
  description?: string;
  dueAt?: string | null;
  maxPoints?: number | null;
  submissionStatus?: 'SUBMITTED' | 'GRADED' | 'RETURNED' | null;
  state: AssignmentState;
  statusLabel: string;
  statusDescription: string;
  statusTone: StatusTone;
  statusIcon: IconName;
  actionLabel: string;
  actionable: boolean;
  /** Original relative order from the two existing list endpoints. */
  sourceIndex: number;
};

type AssignmentBase = Omit<
  AssignmentItem,
  'state' | 'statusLabel' | 'statusDescription' | 'statusTone' | 'statusIcon' | 'actionLabel' | 'actionable'
> & { courseOpen: boolean };

const STATUS_LABELS: Record<AssignmentState, string> = {
  available: 'متاح للتسليم',
  overdue: 'تجاوز الموعد',
  underReview: 'قيد المراجعة',
  graded: 'تم التقييم',
  closed: 'غير متاح',
};

function pastDue(dueAt?: string | null, now = Date.now()): boolean {
  if (!dueAt) return false;
  const time = new Date(dueAt).getTime();
  return Number.isFinite(time) && time < now;
}

function deriveState(input: {
  courseOpen: boolean;
  submissionStatus?: 'SUBMITTED' | 'GRADED' | 'RETURNED' | null;
  dueAt?: string | null;
  now: number;
}): AssignmentState {
  // Closed is a course-level permission, not a grading result.
  if (!input.courseOpen) return 'closed';
  // Submission/grading status always wins over the deadline: an overdue hand-in
  // remains under review or graded, never failed or closed.
  if (input.submissionStatus === 'GRADED') return 'graded';
  if (input.submissionStatus === 'SUBMITTED' || input.submissionStatus === 'RETURNED') {
    return 'underReview';
  }
  return pastDue(input.dueAt, input.now) ? 'overdue' : 'available';
}

function decorate(base: AssignmentBase, now: number): AssignmentItem {
  const { courseOpen, ...rest } = base;
  const state = deriveState({
    courseOpen,
    submissionStatus: base.submissionStatus,
    dueAt: base.dueAt,
    now,
  });
  const returned = base.submissionStatus === 'RETURNED';
  const statuses: Record<AssignmentState, {
    tone: StatusTone;
    icon: IconName;
    description: string;
    action: string;
    actionable: boolean;
  }> = {
    available: {
      tone: 'primary',
      icon: 'assignment',
      description: 'تكليف متاح للتسليم',
      action: 'افتح التكليف',
      actionable: true,
    },
    overdue: {
      tone: 'danger',
      icon: 'warning',
      description: 'انتهى الموعد النهائي، والتسليم لا يزال متاحاً',
      action: 'أرسل الآن',
      actionable: true,
    },
    underReview: {
      tone: returned ? 'warning' : 'info',
      icon: returned ? 'refresh' : 'send',
      description: returned ? 'أُعيد التكليف إليك للتعديل' : 'تم استلام التسليم وهو قيد المراجعة',
      action: 'عرض التسليم',
      actionable: returned,
    },
    graded: {
      tone: 'success',
      icon: 'trophy',
      description: 'تم تقييم التسليم',
      action: 'عرض النتيجة',
      actionable: false,
    },
    closed: {
      tone: 'neutral',
      icon: 'lock',
      description: 'التكليف غير متاح للعرض أو التسليم',
      action: 'للعرض فقط',
      actionable: false,
    },
  };
  const status = statuses[state];
  return {
    ...rest,
    state,
    statusLabel: state === 'underReview' && returned ? 'أُعيد للمراجعة' : STATUS_LABELS[state],
    statusDescription: status.description,
    statusTone: status.tone,
    statusIcon: status.icon,
    actionLabel: status.action,
    actionable: status.actionable,
  };
}

export function courseAssignmentToItem(
  assignment: MyCourseAssignment,
  sourceIndex: number,
  now = Date.now(),
): AssignmentItem {
  return decorate({
    key: `course:${assignment.id}`,
    courseId: assignment.courseId,
    lessonId: assignment.id,
    title: assignment.title,
    description: [assignment.courseTitle, assignment.moduleTitle].filter(Boolean).join(' · '),
    dueAt: assignment.dueAt,
    maxPoints: assignment.maxPoints,
    submissionStatus: assignment.submissionStatus,
    // These items come from the student's accessible-course list. The endpoint
    // already applies course publication and access filtering.
    courseOpen: true,
    sourceIndex,
  }, now);
}

export function schoolAssignmentToItem(
  assignment: MyAssignment,
  sourceIndex: number,
  now = Date.now(),
): AssignmentItem {
  const target = assignment.target === 'CLASS'
    ? `تكليف صفّي${assignment.classGroup?.name ? ` · ${assignment.classGroup.name}` : ''}`
    : 'تكليف مباشر';
  return decorate({
    key: `school:${assignment.id}`,
    courseId: assignment.courseId,
    title: assignment.course.title,
    description: target,
    dueAt: assignment.dueAt,
    // School assignment payloads expose course status but no submission data.
    // Server submission rules check publication/access, not the due date.
    courseOpen: assignment.course.status === 'PUBLISHED',
    sourceIndex,
  }, now);
}

export function remainingLabel(dueAt?: string | null, now = Date.now()): string | null {
  if (!dueAt) return null;
  const time = new Date(dueAt).getTime();
  if (!Number.isFinite(time)) return null;
  const diff = time - now;
  if (diff <= 0) return 'انتهى الموعد';

  const minutes = Math.ceil(diff / 60_000);
  if (minutes < 1) return 'أقل من دقيقة';
  if (minutes < 60) return `تبقى ${countLabel(minutes, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة')}`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `تبقى ${countLabel(hours, 'ساعة', 'ساعتان', 'ساعات', 'ساعة')}`;

  const days = Math.floor(hours / 24);
  return `تبقى ${countLabel(days, 'يوم', 'يومان', 'أيام', 'يوماً')}`;
}

function countLabel(
  value: number,
  one: string,
  two: string,
  few: string,
  many: string,
): string {
  if (value === 1) return `1 ${one}`;
  if (value === 2) return `2 ${two}`;
  if (value <= 10) return `${value} ${few}`;
  return `${value} ${many}`;
}

export function deadlineLabel(dueAt?: string | null): string | null {
  if (!dueAt) return null;
  const time = new Date(dueAt).getTime();
  if (!Number.isFinite(time)) return null;
  return `الموعد النهائي: ${formatScheduleDateTime(dueAt)}`;
}

export function scoreLabel(points?: number | null, maxPoints?: number | null): string | null {
  if (points == null) return null;
  return maxPoints != null && maxPoints > 0 ? `${points} / ${maxPoints} نقطة` : `${points} نقطة`;
}

/** Actionable work first; server-relative order is preserved inside each bucket. */
export function sortAssignments(items: AssignmentItem[]): AssignmentItem[] {
  return [...items].sort((a, b) => priority(a) - priority(b) || a.sourceIndex - b.sourceIndex);
}

function priority(item: AssignmentItem): number {
  if (item.actionable) return 0;
  if (item.state === 'underReview') return 1;
  if (item.state === 'graded') return 2;
  return 3;
}

export function matchesFilter(item: AssignmentItem, filter: AssignmentFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'graded') return item.state === 'graded';
  return item.state !== 'graded' && item.state !== 'closed';
}
