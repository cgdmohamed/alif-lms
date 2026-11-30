import type { NotificationDto } from '../../api/types';
import { resolveNotificationTarget, type NotificationTarget } from '../../notifications/routes';
import type { IconName } from '../icons';
import { colors } from '../../theme';

export type NotificationFilter = 'all' | 'messages' | 'sessions' | 'grades';
export type NotificationVariant =
  | 'message'
  | 'upcoming'
  | 'scheduled'
  | 'grade'
  | 'recording'
  | 'announcement'
  | 'general';

export type NotificationActionHint = { label: string; icon: IconName };

export const NOTIFICATION_FILTERS: ReadonlyArray<{ value: NotificationFilter; label: string }> = [
  { value: 'all', label: 'الكل' },
  { value: 'messages', label: 'الرسائل' },
  { value: 'sessions', label: 'اللقاءات' },
  { value: 'grades', label: 'الدرجات' },
];

/** Maps only types/categories the app already receives; unknown values stay general. */
export function notificationVariant(
  notification: Pick<NotificationDto, 'type' | 'category'>,
): NotificationVariant {
  const { type, category } = notification;
  if (category === 'MESSAGE' || type === 'MESSAGE_NEW' || type.startsWith('MESSAGE_')) return 'message';
  if (type === 'LIVE_STARTING') return 'upcoming';
  if (type.startsWith('LIVE_')) return 'scheduled';
  if (type === 'RECORDING_READY') return 'recording';
  if (type === 'SUBMISSION_GRADED') return 'grade';
  if (type === 'SCHOOL_UPDATED' || category === 'SCHOOL' || type.startsWith('CONTRACT_')) {
    return 'announcement';
  }
  return 'general';
}

export function notificationFilterFor(
  notification: Pick<NotificationDto, 'type' | 'category'>,
): Exclude<NotificationFilter, 'all'> | null {
  switch (notificationVariant(notification)) {
    case 'message':
      return 'messages';
    case 'upcoming':
    case 'scheduled':
    case 'recording':
      return 'sessions';
    case 'grade':
      return 'grades';
    default:
      return null;
  }
}

export function filterNotifications(
  items: ReadonlyArray<NotificationDto>,
  filter: NotificationFilter,
  unreadOnly: boolean,
): NotificationDto[] {
  return items.filter((item) => {
    if (unreadOnly && item.readAt) return false;
    return filter === 'all' || notificationFilterFor(item) === filter;
  });
}

/** The API is newest-first; re-sort after merges/undo so derived lists stay stable. */
export function sortNotifications<T extends { createdAt: string }>(items: ReadonlyArray<T>): T[] {
  return [...items].sort((a, b) => {
    const aTime = Date.parse(a.createdAt);
    const bTime = Date.parse(b.createdAt);
    const safeA = Number.isNaN(aTime) ? 0 : aTime;
    const safeB = Number.isNaN(bTime) ? 0 : bTime;
    return safeB - safeA;
  });
}

export function notificationStyle(
  variant: NotificationVariant,
): { icon: IconName; color: string; tint: string } {
  switch (variant) {
    case 'message':
      return { icon: 'message', color: colors.primary, tint: colors.selected };
    case 'upcoming':
      return { icon: 'clock', color: colors.danger, tint: colors.dangerLight };
    case 'scheduled':
      return { icon: 'schedule', color: colors.primary, tint: colors.selected };
    case 'grade':
      return { icon: 'brand', color: colors.info, tint: colors.infoLight };
    case 'recording':
      return { icon: 'video', color: colors.success, tint: colors.successLight };
    case 'announcement':
      return { icon: 'announcement', color: colors.muted, tint: colors.inactiveSurface };
    default:
      return { icon: 'notifications', color: colors.primary, tint: colors.soft };
  }
}

function isInbox(target: NotificationTarget): boolean {
  return target.kind === 'tab' && target.tab === 'notifications';
}

function genericAction(target: NotificationTarget): NotificationActionHint | null {
  if (isInbox(target)) return null;
  if (target.kind === 'course') {
    return target.lessonId
      ? { label: 'عرض الدرس', icon: 'course' }
      : { label: 'عرض الدورة', icon: 'course' };
  }
  if (target.kind === 'live') return { label: 'عرض اللقاء', icon: 'video' };
  switch (target.tab) {
    case 'courses':
      return { label: 'عرض الدورات', icon: 'course' };
    case 'quizzes':
      return { label: 'عرض الاختبارات', icon: 'quiz' };
    case 'assignments':
      return { label: 'عرض التكليفات', icon: 'assignment' };
    case 'schedule':
      return { label: 'عرض اللقاءات', icon: 'schedule' };
    case 'live':
      return { label: 'عرض اللقاءات المباشرة', icon: 'live' };
    case 'profile':
      return { label: 'عرض الملف الشخصي', icon: 'profile' };
    default:
      return null;
  }
}

/**
 * Actions come only from route hints this app can already open. Anything that
 * resolves to the inbox has no contextual action; the card still opens details.
 */
export function contextualActionHint(notification: NotificationDto): NotificationActionHint | null {
  const target = resolveNotificationTarget(notification.payload);
  if (isInbox(target)) return null;

  switch (notificationVariant(notification)) {
    case 'upcoming':
      // The payload has no status/expiry, so a stale session could still carry a
      // join hint. Offer a safe destination and let the app's existing availability
      // check decide whether the user can actually join.
      return target.kind === 'live' ? { label: 'عرض اللقاء', icon: 'video' } : null;
    case 'scheduled':
      if (target.kind === 'live') return { label: 'عرض اللقاء', icon: 'video' };
      return target.kind === 'tab' && target.tab === 'schedule'
        ? { label: 'عرض اللقاءات', icon: 'schedule' }
        : null;
    case 'recording':
      // No recording route exists in the mobile app; open the lesson when the
      // payload points to one instead of pretending a recorder can be launched.
      if (target.kind === 'course' && target.lessonId) return { label: 'عرض الدرس', icon: 'play' };
      return target.kind === 'tab' && target.tab === 'schedule'
        ? { label: 'عرض اللقاءات', icon: 'schedule' }
        : null;
    case 'grade':
      if (target.kind === 'course') {
        return target.lessonId
          ? { label: 'عرض النتيجة', icon: 'brand' }
          : { label: 'عرض الدورة', icon: 'course' };
      }
      return target.kind === 'tab' && target.tab === 'assignments'
        ? { label: 'عرض التكليفات', icon: 'assignment' }
        : null;
    case 'message':
      // Messaging is not a mobile destination yet, so only use a real hinted route.
      return genericAction(target);
    case 'announcement':
    case 'general':
    default:
      return genericAction(target);
  }
}
