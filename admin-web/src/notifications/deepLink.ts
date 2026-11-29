import type { TabKey } from '../components/Layout';

/** Normalized destination for a notification tap or a service-worker click. */
export type NotificationDeepLink = {
  tab: TabKey;
  courseId?: string;
  invoiceId?: string;
  sessionId?: string;
  schoolId?: string;
  schoolName?: string;
  announcementId?: string;
  tabKey?: string;
  openProfile?: boolean;
};

const TABS: TabKey[] = ['overview', 'schools', 'library', 'billing', 'live', 'announcements'];
const SCHOOL_TABS = new Set(['overview', 'staff', 'members', 'licenses', 'billing', 'live']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/** Payloads may be missing or malformed; only the `route` object is used. */
export function readNotificationRoute(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null;
  return isRecord(payload.route) ? payload.route : null;
}

/** Unknown route hints deliberately fall back to the overview tab. */
export function notificationDeepLink(input: unknown): NotificationDeepLink {
  const route = isRecord(input) ? input : {};
  const hintedTab = text(route.tab) ?? '';
  const tab: TabKey = TABS.includes(hintedTab as TabKey)
    ? (hintedTab as TabKey)
    : hintedTab === 'course'
      ? 'library'
      : 'overview';
  const hintedKey = text(route.tabKey) ?? '';
  const mappedKey = hintedKey === 'students' ? 'members' : hintedKey;

  return {
    tab,
    ...(text(route.courseId) ? { courseId: text(route.courseId) } : {}),
    ...(text(route.invoiceId) ? { invoiceId: text(route.invoiceId) } : {}),
    ...(text(route.sessionId) ? { sessionId: text(route.sessionId) } : {}),
    ...(text(route.schoolId) ? { schoolId: text(route.schoolId) } : {}),
    ...(text(route.schoolName) ? { schoolName: text(route.schoolName) } : {}),
    ...(text(route.announcementId) ? { announcementId: text(route.announcementId) } : {}),
    ...(SCHOOL_TABS.has(mappedKey) ? { tabKey: mappedKey } : {}),
    ...(text(route.key) === 'profile' ? { openProfile: true } : {}),
  };
}
