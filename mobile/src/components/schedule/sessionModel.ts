import { api } from '../../api/client';
import type { CourseDetail, LiveSession, Me } from '../../api/types';

/** A SCHEDULED session becomes joinable this long before its reserved slot. */
export const NEAR_FUTURE_MS = 15 * 60 * 1000;

/**
 * Join must never be offered for terminal sessions. RTC token issuance stamps
 * attendance, so callers only invoke it after an explicit join press.
 */
export function canJoinSession(session: LiveSession, now: number): boolean {
  if (session.status === 'CANCELLED' || session.status === 'ENDED') return false;
  if (session.status === 'LIVE') return true;
  if (session.status !== 'SCHEDULED') return false;
  const startsAt = Date.parse(session.scheduledAt);
  if (!Number.isFinite(startsAt)) return false;
  const untilStart = startsAt - now;
  return untilStart >= 0 && untilStart <= NEAR_FUTURE_MS;
}

export type SessionGroup = 'live' | 'upcoming' | 'past';

/** Status wins over the clock: ended/cancelled sessions never count as upcoming. */
export function classifySession(session: LiveSession, now: number): SessionGroup {
  if (session.status === 'LIVE') return 'live';
  if (session.status === 'CANCELLED' || session.status === 'ENDED') return 'past';
  const startsAt = Date.parse(session.scheduledAt);
  return Number.isFinite(startsAt) && startsAt >= now ? 'upcoming' : 'past';
}

export function byScheduledTime(a: LiveSession, b: LiveSession): number {
  return Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt);
}

export function classifySessions(sessions: LiveSession[], now: number) {
  const live: LiveSession[] = [];
  const upcoming: LiveSession[] = [];
  const past: LiveSession[] = [];
  for (const session of sessions) {
    const group = classifySession(session, now);
    if (group === 'live') live.push(session);
    else if (group === 'upcoming') upcoming.push(session);
    else past.push(session);
  }
  live.sort(byScheduledTime);
  upcoming.sort(byScheduledTime);
  past.sort((a, b) => byScheduledTime(b, a));
  return { live, upcoming, past };
}

/** Existing instructor/admin/owner permission rule, shared by the live views. */
export function canManageSession(me: Me | null, session: LiveSession): boolean {
  return (
    me?.id === session.instructorId ||
    me?.schoolRole === 'SCHOOL_ADMIN' ||
    me?.globalRole === 'PLATFORM_OWNER'
  );
}

const STATUS_ACTION_PATH = (session: LiveSession, action: 'start' | 'end') =>
  `/live/sessions/${session.id}/${action}`;

export function changeSessionStatus(session: LiveSession, action: 'start' | 'end') {
  return api(STATUS_ACTION_PATH(session, action), { method: 'POST' });
}

type RecordingLessonMap = Record<string, string>;

/** Maps ended recordings to a published LIVE_RECORDING lesson, when one exists. */
export async function resolveRecordingLessons(sessions: LiveSession[]): Promise<RecordingLessonMap> {
  const recorded = sessions.filter((item) => item.status === 'ENDED' && item.hasRecording);
  const courseIds = [...new Set(recorded.map((item) => item.courseId))];
  if (courseIds.length === 0) return {};

  const batches = await Promise.all(courseIds.map(async (courseId) => {
    try {
      const course = await api<CourseDetail>(`/library/courses/${courseId}`);
      return course.modules
        .flatMap((module) => module.lessons)
        .filter((lesson) => lesson.type === 'LIVE_RECORDING' && lesson.liveSessionId)
        .map((lesson) => [lesson.liveSessionId as string, lesson.id] as const);
    } catch {
      return [];
    }
  }));

  const result: RecordingLessonMap = {};
  for (const [sessionId, lessonId] of batches.flat()) result[sessionId] = lessonId;
  return result;
}
