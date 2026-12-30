import type {
  AddRunInstructorsInput,
  AuditLogDto,
  AuditLogQuery,
  AddRunMembersInput,
  AnnouncementAudienceInput,
  AnnouncementDto,
  AnnouncementInput,
  AnnouncementMessage,
  AnnouncementPreview,
  CourseRunDetail,
  CourseRunInstructorResult,
  CourseRunListQuery,
  CourseRunMemberResult,
  CourseRunRemovalResult,
  CourseRunSummary,
  CreateCourseRunInput,
  CreateInstructorInput,
  CreateStaffInput,
  DeactivateStaffResult,
  EligibleCourseRunInstructor,
  EligibleInstructorQuery,
  Instructor360,
  InstructorAssignment,
  InstructorDto,
  InstructorListQuery,
  MonitoringStatus,
  NotificationDto,
  NotificationList,
  NotificationSince,
  Paginated,
  PushSubscribeInput,
  PushSubscriptionSummary,
  PushWebConfig,
  ReportKind,
  ReportQuery,
  ReportResult,
  ReportSummary,
  Session,
  StaffDto,
  StaffListQuery,
  UnreadCount,
  UpdateCourseRunInput,
  UpdateInstructorContextInput,
  UpdateStaffInput,
} from './types';

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
const STORAGE_KEY = 'alif.admin.session';

/** WebSocket lives at the API origin root (`/ws`), not under `/api/v1`. */
export function wsUrl(path = '/ws'): string {
  const url = new URL(API_URL, window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = path;
  url.search = '';
  url.hash = '';
  return url.toString();
}
/** Turns a server-owned `/media/...` URL into a playable absolute URL. */
export function resolveMediaUrl(mediaUrl?: string | null): string | null {
  if (!mediaUrl) return null;
  if (/^https?:\/\//i.test(mediaUrl)) return mediaUrl;
  if (!/^\/media\//.test(mediaUrl)) return null;
  return `${API_URL.replace(/\/api\/v1\/?$/, '')}${mediaUrl}`;
}

/** Existing name kept for lesson players; both cover and lesson media use the same resolver. */
export const resolveLessonVideoUrl = resolveMediaUrl;

type Listener = () => void;
const listeners = new Set<Listener>();

function readStoredSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

let session = readStoredSession();

export const authStore = {
  get: () => session,
  set(next: Session | null) {
    session = next;
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Set false for public endpoints such as /auth/login. */
  auth?: boolean;
};

async function parseError(response: Response): Promise<ApiError> {
  let message = `طلب غير ناجح (${response.status})`;
  let code = 'REQUEST_FAILED';
  let details: unknown;
  try {
    const payload = (await response.json()) as {
      error?: { message?: string; code?: string; details?: unknown };
    };
    if (payload.error?.message) message = payload.error.message;
    if (payload.error?.code) code = payload.error.code;
    details = payload.error?.details;
  } catch {
    // Non-JSON error body — keep the fallback message.
  }
  return new ApiError(message, response.status, code, details);
}

async function refreshSession(): Promise<Session | null> {
  const current = authStore.get();
  if (!current?.refreshToken) return null;
  try {
    const response = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    if (!response.ok) return null;
    const next = (await response.json()) as Session;
    authStore.set(next);
    return next;
  } catch {
    return null;
  }
}

async function headers(options: ApiOptions): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (options.body !== undefined) result['Content-Type'] = 'application/json';
  if (options.auth !== false && authStore.get()?.accessToken) {
    result.Authorization = `Bearer ${authStore.get()?.accessToken}`;
  }
  return result;
}

/** JSON API call with transparent access-token refresh and Arabic error messages. */
export async function api<T>(path: string, options: ApiOptions = {}, retry = true): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    cache: 'no-store',
    headers: await headers(options),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  if (response.status === 401 && options.auth !== false && retry) {
    const renewed = await refreshSession();
    if (renewed) return api<T>(path, options, false);
    authStore.set(null);
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

/** Multipart upload with the same transparent access-token refresh as api(). */
export async function apiUpload<T>(path: string, body: FormData, retry = true): Promise<T> {
  const token = authStore.get()?.accessToken;
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    cache: 'no-store',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  });

  if (response.status === 401 && retry) {
    const renewed = await refreshSession();
    if (renewed) return apiUpload<T>(path, body, false);
    authStore.set(null);
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as T;
}

/** Authenticated file download (used for the invoice PDF). */
export async function apiDownload(path: string, filename: string, retry = true): Promise<void> {
  const response = await fetch(`${API_URL}${path}`, {
    cache: 'no-store',
    headers: await headers({}),
  });
  if (response.status === 401 && retry) {
    const renewed = await refreshSession();
    if (renewed) return apiDownload(path, filename, false);
    authStore.set(null);
  }
  if (!response.ok) throw await parseError(response);

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Notification inbox + web push endpoints (all authenticated). */
export const notificationsApi = {
  list(params: { cursor?: string; limit?: number; unreadOnly?: boolean } = {}): Promise<NotificationList> {
    const query = new URLSearchParams();
    if (params.cursor) query.set('cursor', params.cursor);
    if (params.limit) query.set('limit', String(params.limit));
    if (params.unreadOnly !== undefined) query.set('unreadOnly', String(params.unreadOnly));
    const suffix = query.toString();
    return api<NotificationList>(`/notifications${suffix ? `?${suffix}` : ''}`);
  },
  unreadCount(): Promise<UnreadCount> {
    return api<UnreadCount>('/notifications/unread-count');
  },
  since(after: string): Promise<NotificationSince> {
    return api<NotificationSince>(`/notifications/since?after=${encodeURIComponent(after)}`);
  },
  webConfig(): Promise<PushWebConfig> {
    return api<PushWebConfig>('/notifications/push/web-config');
  },
  markRead(id: string): Promise<NotificationDto> {
    return api<NotificationDto>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
  },
  markAllRead(): Promise<{ updated: number }> {
    return api<{ updated: number }>('/notifications/read-all', { method: 'POST' });
  },
  remove(id: string): Promise<{ deleted: boolean }> {
    return api<{ deleted: boolean }>(`/notifications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  subscribePush(input: PushSubscribeInput): Promise<PushSubscriptionSummary> {
    return api<PushSubscriptionSummary>('/notifications/push/subscribe', {
      method: 'POST',
      body: input,
    });
  },
  unsubscribePush(token: string): Promise<{ revoked: boolean }> {
    return api<{ revoked: boolean }>('/notifications/push/subscribe', {
      method: 'DELETE',
      body: { token },
    });
  },
};

/** Targeted announcements (owner/school admin only; enforced server-side). */
export const announcementsApi = {
  preview(input: AnnouncementAudienceInput): Promise<AnnouncementPreview> {
    return api<AnnouncementPreview>('/announcements/preview', { method: 'POST', body: input });
  },
  create(input: AnnouncementInput): Promise<AnnouncementDto> {
    return api<AnnouncementDto>('/announcements', { method: 'POST', body: input });
  },
  list(params: { schoolId?: string; status?: string; page?: number; pageSize?: number } = {}): Promise<Paginated<AnnouncementDto>> {
    const query = new URLSearchParams();
    if (params.schoolId) query.set('schoolId', params.schoolId);
    if (params.status) query.set('status', params.status);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    const suffix = query.toString();
    return api<Paginated<AnnouncementDto>>(`/announcements${suffix ? `?${suffix}` : ''}`);
  },
  get(id: string): Promise<AnnouncementDto> {
    return api<AnnouncementDto>(`/announcements/${encodeURIComponent(id)}`);
  },
  message(id: string): Promise<AnnouncementMessage> {
    return api<AnnouncementMessage>(`/announcements/${encodeURIComponent(id)}/message`);
  },
  update(id: string, input: AnnouncementInput): Promise<AnnouncementDto> {
    return api<AnnouncementDto>(`/announcements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
  },
  cancel(id: string): Promise<AnnouncementDto> {
    return api<AnnouncementDto>(`/announcements/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  },
  remove(id: string): Promise<void> {
    return api<void>(`/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

/** Platform staff management (all authenticated, permission checked server-side). */
export const staffApi = {
  list(query: StaffListQuery = {}): Promise<Paginated<StaffDto>> {
    const params = new URLSearchParams();
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    if (query.q) params.set('q', query.q);
    if (query.role) params.set('role', query.role);
    if (query.status) params.set('status', query.status);
    const suffix = params.toString();
    return api<Paginated<StaffDto>>(`/staff${suffix ? `?${suffix}` : ''}`);
  },
  create(input: CreateStaffInput): Promise<StaffDto> {
    return api<StaffDto>('/staff', { method: 'POST', body: input });
  },
  update(userId: string, input: UpdateStaffInput): Promise<StaffDto> {
    return api<StaffDto>(`/staff/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: input,
    });
  },
  deactivate(userId: string): Promise<DeactivateStaffResult> {
    return api<DeactivateStaffResult>(`/staff/${encodeURIComponent(userId)}/deactivate`, {
      method: 'POST',
    });
  },
};

/** Audit log read view; the server scopes school admins to their own tenant. */
export const auditApi = {
  list(query: AuditLogQuery = {}): Promise<Paginated<AuditLogDto>> {
    const params = new URLSearchParams();
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.actorId) params.set('actorId', query.actorId);
    if (query.action) params.set('action', query.action);
    if (query.targetType) params.set('targetType', query.targetType);
    if (query.targetId) params.set('targetId', query.targetId);
    if (query.schoolId) params.set('schoolId', query.schoolId);
    const suffix = params.toString();
    return api<Paginated<AuditLogDto>>(`/audit${suffix ? `?${suffix}` : ''}`);
  },
};

/** Owner-only operational diagnostics (counts and configured interval only). */
export const monitoringApi = {
  status(): Promise<MonitoringStatus> {
    return api<MonitoringStatus>('/monitoring');
  },
};

/** Read-only dashboards; all role and tenant checks are repeated on the server. */
export const reportsApi = {
  get(kind: ReportKind, query: ReportQuery = {}): Promise<ReportResult> {
    const params = reportQueryParams(query);
    const suffix = params.toString();
    return api<ReportResult>(`/reports/${kind}${suffix ? `?${suffix}` : ''}`);
  },
  summary(kind: ReportKind, query: ReportQuery = {}): Promise<ReportSummary> {
    const params = reportQueryParams(query);
    const suffix = params.toString();
    return api<ReportSummary>(`/reports/${kind}/summary${suffix ? `?${suffix}` : ''}`);
  },
  download(kind: ReportKind, query: ReportQuery = {}): Promise<void> {
    const params = reportQueryParams(query);
    const suffix = params.toString();
    return apiDownload(`/reports/${kind}.csv${suffix ? `?${suffix}` : ''}`, `${kind}.csv`);
  },
};

function reportQueryParams(query: ReportQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
  for (const key of [
    'schoolId',
    'classGroupId',
    'courseRunId',
    'courseId',
    'instructorId',
    'studentId',
    'from',
    'to',
  ] as const) {
    if (query[key]) params.set(key, query[key]);
  }
  return params;
}

/** Instructor directory and 360 views; static STAFF_* permissions are enforced server-side. */
export const instructorApi = {
  list(query: InstructorListQuery = {}): Promise<Paginated<InstructorDto>> {
    const params = new URLSearchParams();
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    if (query.q) params.set('q', query.q);
    if (query.specialization) params.set('specialization', query.specialization);
    if (query.status) params.set('status', query.status);
    const suffix = params.toString();
    return api<Paginated<InstructorDto>>(`/instructors${suffix ? `?${suffix}` : ''}`);
  },
  create(input: CreateInstructorInput): Promise<InstructorDto> {
    return api<InstructorDto>('/instructors', { method: 'POST', body: input });
  },
  updateContext(userId: string, input: UpdateInstructorContextInput): Promise<InstructorDto> {
    return api<InstructorDto>(`/instructors/${encodeURIComponent(userId)}/context`, {
      method: 'PATCH',
      body: input,
    });
  },
  deactivate(userId: string): Promise<DeactivateStaffResult> {
    return api<DeactivateStaffResult>(`/instructors/${encodeURIComponent(userId)}/deactivate`, {
      method: 'POST',
    });
  },
  profile(userId: string): Promise<Instructor360> {
    return api<Instructor360>(`/instructors/${encodeURIComponent(userId)}/360`);
  },
  assignments(
    userId: string,
    query: { page?: number; pageSize?: number; schoolId?: string } = {},
  ): Promise<Paginated<InstructorAssignment>> {
    const params = new URLSearchParams();
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    if (query.schoolId) params.set('schoolId', query.schoolId);
    const suffix = params.toString();
    return api<Paginated<InstructorAssignment>>(
      `/instructors/${encodeURIComponent(userId)}/assignments${suffix ? `?${suffix}` : ''}`,
    );
  },
};

/** School-owned training groups with frozen student membership. */
export const courseRunsApi = {
  list(schoolId: string, query: CourseRunListQuery = {}): Promise<Paginated<CourseRunSummary>> {
    const params = new URLSearchParams();
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    if (query.q) params.set('q', query.q);
    if (query.courseId) params.set('courseId', query.courseId);
    if (query.status) params.set('status', query.status);
    if (query.instructorId) params.set('instructorId', query.instructorId);
    const suffix = params.toString();
    return api<Paginated<CourseRunSummary>>(
      `/schools/${schoolId}/course-runs${suffix ? `?${suffix}` : ''}`,
    );
  },
  get(schoolId: string, runId: string): Promise<CourseRunDetail> {
    return api<CourseRunDetail>(`/schools/${schoolId}/course-runs/${encodeURIComponent(runId)}`);
  },
  assignCourse(schoolId: string, runId: string): Promise<{ assigned: number }> {
    return api(`/schools/${schoolId}/course-runs/${encodeURIComponent(runId)}/assign-course`, { method: 'POST' });
  },
  eligibleInstructors(
    schoolId: string,
    query: EligibleInstructorQuery = {},
  ): Promise<Paginated<EligibleCourseRunInstructor>> {
    const params = new URLSearchParams();
    if (query.page !== undefined) params.set('page', String(query.page));
    if (query.pageSize !== undefined) params.set('pageSize', String(query.pageSize));
    if (query.q) params.set('q', query.q);
    const suffix = params.toString();
    return api<Paginated<EligibleCourseRunInstructor>>(
      `/schools/${schoolId}/course-runs/eligible-instructors${suffix ? `?${suffix}` : ''}`,
    );
  },
  create(schoolId: string, input: CreateCourseRunInput): Promise<CourseRunDetail> {
    return api<CourseRunDetail>(`/schools/${schoolId}/course-runs`, {
      method: 'POST',
      body: input,
    });
  },
  update(schoolId: string, runId: string, input: UpdateCourseRunInput): Promise<CourseRunDetail> {
    return api<CourseRunDetail>(`/schools/${schoolId}/course-runs/${encodeURIComponent(runId)}`, {
      method: 'PATCH',
      body: input,
    });
  },
  addMembers(
    schoolId: string,
    runId: string,
    input: AddRunMembersInput,
  ): Promise<CourseRunMemberResult> {
    return api<CourseRunMemberResult>(
      `/schools/${schoolId}/course-runs/${encodeURIComponent(runId)}/members`,
      { method: 'POST', body: input },
    );
  },
  removeMember(schoolId: string, runId: string, memberId: string): Promise<CourseRunRemovalResult> {
    return api<CourseRunRemovalResult>(
      `/schools/${schoolId}/course-runs/${encodeURIComponent(runId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' },
    );
  },
  addInstructors(
    schoolId: string,
    runId: string,
    input: AddRunInstructorsInput,
  ): Promise<CourseRunInstructorResult> {
    return api<CourseRunInstructorResult>(
      `/schools/${schoolId}/course-runs/${encodeURIComponent(runId)}/instructors`,
      { method: 'POST', body: input },
    );
  },
  removeInstructor(
    schoolId: string,
    runId: string,
    userId: string,
  ): Promise<CourseRunRemovalResult> {
    return api<CourseRunRemovalResult>(
      `/schools/${schoolId}/course-runs/${encodeURIComponent(runId)}/instructors/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    );
  },
};

export const sarToHalalas = (sar: string | number): number => Math.round(Number(sar) * 100);
/** Grouped amounts use the viewer's locale and numbering system. */
export const formatSar = (halalas: number): string =>
  `${new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(halalas / 100)} ر.س`;
/** Dates use the viewer's locale and numbering system. */
export const formatDate = (value?: string): string =>
  value
    ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : '—';

/** Timetable rows use the viewer's locale and clock preference. */
export const formatTime = (value: string): string =>
  new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
