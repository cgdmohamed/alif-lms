/**
 * Turns the server's route hints into destinations that exist in this app.
 * Hints only ever contain ids; anything unknown falls back to the inbox.
 */

export type NotificationTarget =
  | {
      kind: 'tab';
      tab: 'courses' | 'quizzes' | 'assignments' | 'schedule' | 'live' | 'notifications' | 'profile';
    }
  | { kind: 'course'; courseId: string; lessonId?: string }
  | { kind: 'live'; sessionId: string };

const INBOX: NotificationTarget = { kind: 'tab', tab: 'notifications' };

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value.trim() ? value : null;
}

function routeFromValue(value: unknown): Record<string, unknown> | null {
  const direct = asRecord(value);
  if (direct) return direct;
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value) as unknown);
    } catch {
      return null;
    }
  }
  return null;
}

/** Accepts a NotificationDto payload or the `data` object carried by an Expo push. */
export function routeHintFrom(source: unknown): Record<string, unknown> | null {
  const record = asRecord(source);
  if (!record) return null;
  const nested = routeFromValue(record.route);
  if (nested) return nested;
  const payload = asRecord(record.payload);
  return payload ? routeFromValue(payload.route) : null;
}

/** Push data carries the notification id, inbox items carry it on the DTO itself. */
export function notificationIdFromData(data: unknown): string | null {
  const record = asRecord(data);
  return record ? stringField(record, 'notificationId') ?? stringField(record, 'id') : null;
}

function courseTarget(courseId: string, lessonId: string | null): NotificationTarget {
  return lessonId ? { kind: 'course', courseId, lessonId } : { kind: 'course', courseId };
}

/**
 * Known mobile tabs are opened directly; web-only hints (schools/billing), broken
 * hints and unknown values all land on the inbox instead of crashing.
 */
export function resolveNotificationTarget(source: unknown): NotificationTarget {
  const hint = routeHintFrom(source);
  if (!hint) return INBOX;

  const destination = stringField(hint, 'tab') ?? stringField(hint, 'key');
  if (!destination) return INBOX;

  const courseId = stringField(hint, 'courseId');
  const lessonId = stringField(hint, 'lessonId');
  const sessionId = stringField(hint, 'sessionId');
  const assignmentId = stringField(hint, 'assignmentId');

  switch (destination) {
    case 'course':
      if (courseId) return courseTarget(courseId, lessonId);
      // A lesson/submission hint without a course id cannot be opened directly.
      return { kind: 'tab', tab: assignmentId ? 'assignments' : 'courses' };
    case 'library':
      return courseId ? courseTarget(courseId, lessonId) : { kind: 'tab', tab: 'courses' };
    case 'live':
      return sessionId ? { kind: 'live', sessionId } : { kind: 'tab', tab: 'live' };
    case 'quizzes':
      return { kind: 'tab', tab: 'quizzes' };
    case 'assignments':
      return { kind: 'tab', tab: 'assignments' };
    case 'schedule':
      return { kind: 'tab', tab: 'schedule' };
    case 'profile':
      return { kind: 'tab', tab: 'profile' };
    case 'notifications':
      return INBOX;
    default:
      return INBOX;
  }
}
