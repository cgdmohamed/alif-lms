import type {
  ActivityConfig,
  ActivityKind,
  LiveActivitySummary,
  ParticipantMode,
} from '@alif/activities';

export type GlobalRole =
  | 'PLATFORM_OWNER'
  | 'PLATFORM_OPERATIONS'
  | 'PLATFORM_CONTENT_MANAGER'
  | 'PLATFORM_FINANCE'
  | 'PLATFORM_INSTRUCTOR'
  | 'NONE';
/** Platform-wide permissions returned by /auth/me; staff and school actions are gated by these. */
export type PlatformPermission =
  | 'STAFF_READ'
  | 'STAFF_CREATE'
  | 'STAFF_UPDATE'
  | 'STAFF_DEACTIVATE'
  | 'SCHOOL_MANAGE'
  | 'FINANCE_MANAGE'
  | 'INDIVIDUALS_READ'
  | 'INDIVIDUALS_MANAGE';
export type SchoolRole = 'SCHOOL_ADMIN' | 'SCHOOL_TEACHER' | 'STUDENT';
export type MembershipRole = SchoolRole;
export type LiveDeliveryMode = 'PLATFORM_ONLY' | 'SCHOOL_ONLY' | 'BOTH';
export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type LessonType = 'VIDEO' | 'TEXT' | 'LIVE_RECORDING' | 'LIVE';
export type LessonKind = 'LESSON' | 'QUIZ' | 'ASSIGNMENT' | 'ACTIVITY';
export type SubmissionType = 'TEXT' | 'FILE' | 'BOTH';
export type SubmissionStatus = 'SUBMITTED' | 'GRADED' | 'RETURNED';
export type InvoiceStatus = 'DRAFT' | 'AWAITING_TRANSFER' | 'PARTIAL' | 'PAID' | 'VOID';
export type PaymentApprovalStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
export type LicenseStatus = 'PENDING' | 'ACTIVE' | 'EXPIRED';
export type LiveSessionStatus = 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
export type LiveDeliverySource = 'PLATFORM' | 'SCHOOL';
export type AssignmentTarget = 'CLASS' | 'STUDENT';
export type CourseRunStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

// ------------------------- notifications ------------------------------------

export type NotificationType =
  | 'LIVE_SCHEDULED'
  | 'LIVE_UPDATED'
  | 'LIVE_CANCELLED'
  | 'LIVE_STARTING'
  | 'RECORDING_READY'
  | 'ASSIGNMENT_CREATED'
  | 'ASSIGNMENT_DUE_SOON'
  | 'ASSIGNMENT_OVERDUE'
  | 'SUBMISSION_SUBMITTED'
  | 'SUBMISSION_GRADED'
  | 'ACCESS_REQUEST_SUBMITTED'
  | 'ACCESS_REQUEST_RESOLVED'
  | 'INVOICE_ISSUED'
  | 'PAYMENT_RECORDED'
  | 'INSTALLMENT_DUE'
  | 'LICENSE_STATUS_CHANGED'
  | 'CONTRACT_RENEWED'
  | 'CONTRACT_EXPIRED'
  | 'MEMBER_CREATED'
  | 'MEMBER_UPDATED'
  | 'STUDENT_CODE_REGENERATED'
  | 'SECURITY_CHANGED'
  | 'SCHOOL_UPDATED'
  | 'MESSAGE_NEW';

export type NotificationCategory =
  | 'LIVE'
  | 'LEARNING'
  | 'BILLING'
  | 'ACCESS'
  | 'ACCOUNT'
  | 'SCHOOL'
  | 'MESSAGE';

/** Route hints are untrusted metadata from the server; never assume secrets live here. */
export type NotificationRouteHint = {
  tab?: string;
  tabKey?: string;
  sessionId?: string;
  schoolId?: string;
  schoolName?: string;
  courseId?: string;
  assignmentId?: string;
  lessonId?: string;
  studentId?: string;
  membershipId?: string;
  accessRequestId?: string;
  invoiceId?: string;
  [key: string]: unknown;
};

export type NotificationPayload = {
  route?: NotificationRouteHint;
  [key: string]: unknown;
} | null;

export type NotificationDto = {
  id: string;
  type: NotificationType | string;
  category: NotificationCategory | string;
  title: string;
  body: string;
  payload: NotificationPayload;
  readAt: string | null;
  createdAt: string;
  schoolId: string | null;
  announcementId?: string | null;
};

export type NotificationList = { items: NotificationDto[]; nextCursor: string | null };
export type NotificationSince = { items: NotificationDto[] };
export type UnreadCount = { count: number };
export type PushWebConfig = { enabled: boolean; publicKey: string | null };
export type PushSubscribeInput = {
  platform: 'WEB';
  token: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
};
export type PushSubscriptionSummary = {
  id: string;
  platform: string;
  createdAt: string;
};
export type RealtimeEvent<T = unknown> = {
  id: string;
  type: string;
  data: T;
  createdAt: string;
};

// ------------------------- announcements ------------------------------------

export type AnnouncementAudience =
  | 'PLATFORM_ALL'
  | 'PLATFORM_ROLE'
  | 'SCHOOL_ALL'
  | 'SCHOOL_ROLE'
  | 'CLASS_GROUP'
  | 'COURSE_RUN';

export type AnnouncementStatus = 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED';

export type AnnouncementInput = {
  audience: AnnouncementAudience;
  title: string;
  body: string;
  schoolId?: string;
  platformRole?: GlobalRole;
  schoolRole?: SchoolRole;
  classGroupId?: string;
  courseRunId?: string;
  scheduledAt?: string;
};

export type AnnouncementAudienceInput = Omit<AnnouncementInput, 'title' | 'body'>;

export type AnnouncementPreview = {
  count: number;
  sample: Array<{ id: string; name: string }>;
  audienceLabel: string;
};

export type AnnouncementStats = {
  delivered: number;
  read: number;
  unread: number;
  readRate: number;
};

export type AnnouncementDto = {
  id: string;
  authorId: string;
  authorName: string;
  schoolId: string | null;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  platformRole: GlobalRole | null;
  schoolRole: SchoolRole | null;
  classGroupId: string | null;
  courseRunId: string | null;
  audienceLabel: string;
  status: AnnouncementStatus;
  scheduledAt: string | null;
  sentAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  stats: AnnouncementStats;
};

/** Full message returned to a recipient whose notification receipt grants access. */
export type AnnouncementMessage = {
  id: string;
  title: string;
  body: string;
  sentAt: string | null;
};

/** Server-side pagination envelope shared by all list endpoints. */
export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

/** Read-only reports: the server owns the column whitelist and tenant scope. */
export type ReportKind =
  | 'students'
  | 'schools'
  | 'classes'
  | 'courses'
  | 'instructors'
  | 'sessions'
  | 'activities'
  | 'groups'
  | 'financial'
  | 'licensing';
export type ReportColumn = { key: string; label: string; numeric?: boolean };
export type ReportValue = string | number | boolean | null;
export type ReportRow = Record<string, ReportValue>;
export type ReportQuery = {
  page?: number;
  pageSize?: number;
  schoolId?: string;
  classGroupId?: string;
  courseRunId?: string;
  courseId?: string;
  instructorId?: string;
  studentId?: string;
  from?: string;
  to?: string;
};
export type ReportResult = Paginated<ReportRow> & {
  kind: ReportKind;
  columns: ReportColumn[];
};
export type ReportSummaryFormat = 'number' | 'percent' | 'currency';
export type ReportSummaryMetric = {
  key: string;
  label: string;
  value: number;
  format: ReportSummaryFormat;
};
export type ReportSummarySeries = {
  key: string;
  title: string;
  description: string;
  format: ReportSummaryFormat;
  style: 'bars' | 'donut';
  items: Array<{ key: string; label: string; value: number }>;
};
/** GET /reports/:kind/summary — complete filtered data, independent of table pagination. */
export type ReportSummary = {
  kind: ReportKind;
  total: number;
  metrics: ReportSummaryMetric[];
  series: ReportSummarySeries[];
};

/** Compact results from GET /search; no credentials or gated content is included. */
export type CourseSearchHit = {
  id: string;
  title: string;
  status: CourseStatus;
  targetAudience: string;
  coverUrl: string | null;
};

export type StudentSearchHit = {
  membershipId: string;
  schoolId: string;
  name: string;
  email: string;
  studentCode: string | null;
  className: string | null;
  schoolName: string;
};

export type TrainerSearchHit = {
  membershipId: string;
  schoolId: string;
  userId: string;
  name: string;
  email: string;
  role: MembershipRole;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  schoolName: string;
};

export type InvoiceSearchHit = {
  id: string;
  number: string;
  status: InvoiceStatus;
  totalHalalas: number;
  schoolName: string;
};

export type SchoolSearchHit = {
  id: string;
  name: string;
  code: string;
  status: 'ACTIVE' | 'SUSPENDED';
};

export type SearchResult = {
  query: string;
  groups: {
    courses: CourseSearchHit[];
    students: StudentSearchHit[];
    trainers: TrainerSearchHit[];
    invoices: InvoiceSearchHit[];
    schools: SchoolSearchHit[];
  };
};

export type SearchGroupKey = keyof SearchResult['groups'];
export type SearchSelection = {
  [K in SearchGroupKey]: { group: K; item: SearchResult['groups'][K][number] };
}[SearchGroupKey];

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  globalRole: GlobalRole;
  /** All platform roles for the user; optional for sessions issued before multi-role support. */
  globalRoles?: GlobalRole[];
  schoolId?: string;
  schoolRole?: SchoolRole;
};

export type Session = {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
};

export type Me = SessionUser & {
  avatarUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  /** Optional so older /auth/me payloads remain compatible. */
  permissions?: PlatformPermission[];
  memberships: Array<{
    schoolId: string;
    role: SchoolRole;
    classGroupId?: string;
    studentCode?: string;
    school: { name: string; code: string; liveDeliveryMode: LiveDeliveryMode };
  }>;
};

// ------------------------- platform staff -----------------------------------

export type StaffStatus = 'ACTIVE' | 'INACTIVE';

/** Safe staff projection: no password hash, tokens or other credentials. */
export type StaffDto = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  globalRole: GlobalRole;
  globalRoles: GlobalRole[];
  active: boolean;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StaffListQuery = {
  page?: number;
  pageSize?: number;
  q?: string;
  role?: GlobalRole;
  status?: StaffStatus;
};

export type CreateStaffInput = {
  email: string;
  name: string;
  password: string;
  roles: GlobalRole[];
};

export type UpdateStaffInput = {
  name?: string;
  email?: string;
  password?: string;
  roles?: GlobalRole[];
};

export type DeactivateStaffResult = {
  id: string;
  deactivatedAt: string;
  revokedSessions: number;
};

/** Instructor context is stored directly on the platform staff user. */
export type InstructorAvailabilityWindow = { day: number; start: string; end: string };

export type InstructorDto = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  globalRole: GlobalRole;
  globalRoles: GlobalRole[];
  active: boolean;
  deactivatedAt: string | null;
  specializations: string[];
  availability: InstructorAvailabilityWindow[];
  blackoutDates: string[];
  createdAt: string;
  updatedAt: string;
};

export type InstructorListQuery = {
  page?: number;
  pageSize?: number;
  q?: string;
  specialization?: string;
  status?: 'ACTIVE' | 'INACTIVE';
};

export type CreateInstructorInput = {
  email: string;
  name: string;
  password: string;
  specializations: string[];
  availability: InstructorAvailabilityWindow[];
  blackoutDates: string[];
};

export type UpdateInstructorContextInput = {
  specializations?: string[];
  availability?: InstructorAvailabilityWindow[];
  blackoutDates?: string[];
};

export type InstructorSession = {
  id: string;
  schoolId: string;
  courseId: string;
  scheduledAt: string;
  startedAt: string | null;
  endedAt: string | null;
  status: LiveSessionStatus;
  deliverySource: LiveDeliverySource;
  deliveryException: boolean;
  hasRecording: boolean;
  createdAt: string;
  assignedAt?: string;
  attendanceCount?: number;
  school?: { id: string; name: string };
  course?: { id: string; title: string };
};

/** Assignment history merges live sessions with run-level instructor links. */
export type InstructorAssignment = {
  id: string;
  kind: 'SESSION' | 'COURSE_RUN';
  schoolId: string;
  courseId: string;
  school: { id: string; name: string };
  course: { id: string; title: string };
  assignedAt: string;
  scheduledAt: string | null;
  status: LiveSessionStatus | CourseRunStatus;
  attendanceCount?: number;
  hasRecording?: boolean;
  deliverySource?: LiveDeliverySource | null;
  deliveryException?: boolean;
  startedAt?: string | null;
  endedAt?: string | null;
  courseRunId?: string | null;
  runName?: string | null;
  runRole?: 'LEAD' | 'ADDITIONAL' | null;
  createdAt: string;
};

/** School-owned training group; student membership is frozen at selection time. */
export type CourseRunSummary = {
  id: string;
  schoolId: string;
  courseId: string;
  name: string;
  period: string | null;
  status: CourseRunStatus;
  leadInstructorId: string;
  school: { id: string; name: string };
  course: { id: string; title: string };
  leadInstructor: { id: string; name: string };
  memberCount: number;
  instructorCount: number;
  createdAt: string;
  updatedAt: string;
};

export type CourseRunDetail = CourseRunSummary & {
  members: Array<{
    id: string;
    studentId: string;
    sourceClassGroupId: string | null;
    joinedAt: string;
    courseAccess: 'GRANTED' | 'UNASSIGNED' | 'UNAVAILABLE' | 'INACTIVE';
    student: { id: string; name: string; email: string };
  }>;
  instructors: Array<{
    id: string;
    userId: string;
    createdAt: string;
    user: { id: string; name: string; email: string };
  }>;
};

export type CourseRunListQuery = {
  page?: number;
  pageSize?: number;
  q?: string;
  courseId?: string;
  status?: CourseRunStatus;
  instructorId?: string;
};

/** Assignment option from the school-authorized lookup; deliberately excludes email. */
export type EligibleCourseRunInstructor = {
  userId: string;
  name: string;
  source: 'PLATFORM' | 'SCHOOL';
  role: 'PLATFORM_OWNER' | 'PLATFORM_INSTRUCTOR' | 'SCHOOL_ADMIN' | 'SCHOOL_TEACHER';
};

export type EligibleInstructorQuery = { page?: number; pageSize?: number; q?: string };

export type CreateCourseRunInput = {
  name: string;
  courseId: string;
  period?: string;
  status: CourseRunStatus;
  leadInstructorId: string;
  additionalInstructorIds: string[];
  members?: { classGroupIds: string[]; studentIds: string[] };
};

export type UpdateCourseRunInput = {
  name?: string;
  period?: string | null;
  status?: CourseRunStatus;
  leadInstructorId?: string;
};

export type AddRunMembersInput = { classGroupIds: string[]; studentIds: string[] };
export type AddRunInstructorsInput = { userIds: string[] };
export type CourseRunMemberResult = { added: number; totalMembers: number };
export type CourseRunInstructorResult = { added: number };
export type CourseRunRemovalResult = { removed: number };

export type InstructorCourseSummary = {
  courseId: string;
  title: string;
  sessions: number;
  attendedLearners: number;
  lastScheduledAt: string | null;
};

export type Instructor360 = {
  identity: InstructorDto;
  summary: {
    assignedCourses: number;
    sessions: number;
    endedSessions: number;
    attendanceRecords: number;
    activityRuns: number;
    averageScorePercent: number;
  };
  courses: InstructorCourseSummary[];
  sessions: InstructorSession[];
  results: {
    runs: number;
    graded: number;
    averageScorePercent: number;
    lastCompletedAt: string | null;
  };
  activity: Array<{ id: string; action: string; at: string }>;
};

export type AccountSession = {
  id: string;
  createdAt: string;
  expiresAt: string;
  current: boolean;
};

export type AccountLoginMethod = 'PASSWORD' | 'STUDENT_CODE' | 'UNKNOWN';

export type AccountLoginEvent = {
  id: string;
  createdAt: string;
  method: AccountLoginMethod;
  ip: string | null;
  userAgent: string | null;
  schoolId: string | null;
};

export type AccountProfile = {
  user: Me & { avatarUrl: string | null; createdAt: string; updatedAt: string };
  sessions: AccountSession[];
  loginHistory: AccountLoginEvent[];
};

export type SchoolStatus = 'ACTIVE' | 'SUSPENDED' | 'CLOSED';

export type SchoolDocument = {
  id: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
};

export type SchoolInternalNote = {
  id: string;
  body: string;
  createdAt: string;
  authorId: string;
  authorName: string;
};

export type School = {
  id: string;
  name: string;
  code: string;
  vatNumber?: string | null;
  address?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  liveDeliveryMode: LiveDeliveryMode;
  status: SchoolStatus;
  primaryAdminMembershipId?: string | null;
  createdAt: string;
  classes?: ClassGroup[];
  _count?: { memberships: number; licenses: number; invoices: number };
};

export type MembershipStatus = 'ACTIVE' | 'INACTIVE';

export type ClassGroup = {
  id: string;
  name: string;
  grade?: string | null;
  studentCount: number;
  assignmentCount: number;
  createdAt?: string;
  previousName?: string | null;
  previousGrade?: string | null;
  academicPeriod?: string | null;
  promotedAt?: string | null;
};

export type Member = {
  id: string;
  role: SchoolRole;
  status: MembershipStatus;
  studentCode?: string | null;
  createdAt: string;
  user: { id: string; name: string; email: string; deletionRequestedAt?: string | null; anonymisedAt?: string | null };
  classGroup?: { id: string; name: string } | null;
  statusReason?: string | null;
  previousRole?: MembershipRole | null;
  previousGrade?: string | null;
  academicPeriod?: string | null;
  promotedAt?: string | null;
};

export type SetMemberStatusInput = { status: MembershipStatus; reason?: string };
export type BulkMemberAction =
  | { action: 'DEACTIVATE'; membershipId: string; reason?: string }
  | { action: 'ACTIVATE'; membershipId: string }
  | { action: 'SET_CLASS'; membershipId: string; classGroupId: string | null };
export type BulkMembersInput = { items: BulkMemberAction[]; dryRun?: boolean };
export type BulkMemberResult = {
  membershipId: string;
  action: BulkMemberAction['action'];
  ok: boolean;
  error?: string;
  status?: MembershipStatus;
  classGroupId?: string | null;
  sessionsEnded?: number;
};
export type BulkMembersResult = {
  dryRun: boolean;
  total: number;
  succeeded: number;
  failed: number;
  results: BulkMemberResult[];
};
export type PromoteStudentsInput = {
  membershipIds: string[];
  targetClassGroupId: string;
  period: string;
  reason?: string;
};
export type PromoteStudentsResult = {
  promoted: number;
  targetClassGroupId: string;
  period: string;
};
export type PromoteClassInput = {
  name?: string;
  grade?: string | null;
  period: string;
  reason?: string;
};

export type UpdateMemberInput = {
  name?: string;
  email?: string;
  password?: string;
};

export type UpdatedMember = {
  id: string;
  name: string;
  email: string;
  sessionsEnded: number;
};

/** Minimal option from GET /live/instructors — never includes credentials. */
export type PlatformInstructor = {
  id: string;
  name: string;
  email: string;
  globalRole: GlobalRole;
};

export type CourseCategory = {
  id: string;
  name: string;
};

export type CourseCoverType = 'IMAGE' | 'VIDEO';

export type Course = {
  id: string;
  title: string;
  description?: string;
  /** Safe `/media/<key>` URL; raw storage keys never leave the API. */
  coverUrl?: string;
  coverType?: CourseCoverType;
  targetAudience?: string;
  lengthLabel?: string;
  categories?: CourseCategory[];
  /** Active license seats across the platform and for the current school. */
  totalStudents?: number;
  schoolStudents?: number;
  status: CourseStatus;
  createdAt: string;
  _count?: { modules: number };
};

export type Question = {
  id: string;
  prompt: string;
  options: string[];
  /** Admin-only: the builder needs the correct answer to prefill the editor. */
  correctIndex: number;
  points: number;
  order: number;
  activityKind?: ActivityKind | null;
  activityConfig?: ActivityConfig | null;
};

export type LessonAttachment = {
  id: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
};

export type Lesson = {
  id: string;
  title: string;
  content?: string | null;
  type: LessonType;
  kind: LessonKind;
  /** Safe playback URL or null; raw storage keys never leave the API. */
  videoUrl: string | null;
  publicPreview?: boolean;
  durationSeconds?: number;
  order: number;
  instructions?: string | null;
  dueAt?: string | null;
  submissionType: SubmissionType;
  maxPoints?: number | null;
  timeLimitMinutes?: number | null;
  liveSessionId?: string | null;
  /** Shared activity definition; the private answer spec is never serialized. */
  activityKind?: string | null;
  activityConfig?: unknown;
  questions: Question[];
  attachments: LessonAttachment[];
};

export type Submission = {
  id: string;
  lessonId: string;
  studentId: string;
  text?: string | null;
  fileName?: string | null;
  status: SubmissionStatus;
  isLate?: boolean;
  points?: number | null;
  feedback?: string | null;
  submittedAt: string;
  gradedAt?: string | null;
  student?: { id: string; name: string; email: string };
};

export type Module = {
  id: string;
  title: string;
  order: number;
  lessons: Lesson[];
};

export type CourseDetail = Course & { modules: Module[] };

/** Result of GET /billing/access/:courseId; license details stay minimal. */
export type CourseAccess = {
  allowed: boolean;
  reason?: 'NO_LICENSE' | 'OVER_CAPACITY' | 'NOT_ASSIGNED' | null;
  license: null | { id: string; expiresAt: string; seats: number };
  seats: number;
  used: number;
  remaining: number;
  assigned: boolean;
};

export type CourseAccessRequestStatus = 'PENDING' | 'FULFILLED' | 'DISMISSED';

export type CourseAccessRequest = {
  id: string;
  schoolId: string;
  courseId: string;
  requestedSeats: number;
  note?: string | null;
  status: CourseAccessRequestStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
  course?: { id: string; title: string };
  school?: { id: string; name: string };
  requestedBy?: { id: string; name: string; email: string };
  resolvedBy?: { id: string; name: string } | null;
};

export type OfferItem = {
  id: string;
  courseId: string;
  seats: number;
  periodMonths: number;
  unitPriceHalalas: number;
};

export type Offer = {
  id: string;
  schoolId: string;
  status: string;
  validUntil?: string;
  discountHalalas: number;
  discountBasisPoints?: number;
  discountReason?: string;
  items: OfferItem[];
};

export type Installment = {
  id: string;
  amountHalalas: number;
  bankReference?: string;
  dueAt?: string;
  receivedAt: string;
  note?: string;
  evidenceDocumentId?: string;
  evidenceDocument?: { id: string; fileName: string };
  approvalStatus: PaymentApprovalStatus;
  approvedAt?: string;
  rejectionReason?: string;
};

export type License = {
  id: string;
  schoolId: string;
  courseId: string;
  status: LicenseStatus;
  seats: number;
  periodMonths: number;
  expiresAt: string;
  activatedAt?: string;
  course?: { id: string; title: string };
};

export type Assignment = {
  id: string;
  schoolId: string;
  courseId: string;
  target: AssignmentTarget;
  classGroupId?: string;
  studentId?: string;
  dueAt?: string;
  createdAt: string;
  classGroup?: { id: string; name: string };
  student?: { id: string; name: string };
  course: { id: string; title: string };
};

export type SeatUsage = {
  seats: number;
  used: number;
  remaining: number;
};

export type Invoice = {
  id: string;
  number: string;
  schoolId: string;
  status: InvoiceStatus;
  subtotalHalalas: number;
  discountHalalas: number;
  discountBasisPoints?: number;
  discountReason?: string;
  vatBasisPoints?: number;
  vatAmountHalalas: number;
  totalHalalas: number;
  paidAmountHalalas: number;
  bankAccountRef: string;
  paymentReference: string;
  issuedAt?: string;
  dueAt?: string;
  voidedAt?: string;
  voidReason?: string;
  createdAt: string;
  school?: { id: string; name: string; code: string; vatNumber?: string; address?: string };
  /** Per-course breakdown, present in the detail response. */
  offer?: {
    items: Array<{
      seats: number;
      periodMonths: number;
      unitPriceHalalas: number;
      course?: { id: string; title: string };
    }>;
  };
  installments: Installment[];
  licenses?: License[];
};

export type StatementEntry = {
  id: string;
  occurredAt: string;
  type: 'INVOICE' | 'DISCOUNT' | 'PAYMENT' | 'VOID';
  reference: string;
  descriptionAr: string;
  amountHalalas: number;
  amountSar: string;
  balanceHalalas: number;
  balanceSar: string;
  effective: boolean;
  status: string;
};

export type SchoolStatement = {
  schoolId: string;
  schoolName: string;
  currency: 'SAR';
  generatedAt: string;
  from: string | null;
  to: string | null;
  openingBalanceHalalas: number;
  openingBalanceSar: string;
  entries: StatementEntry[];
  totalInvoicedHalalas: number;
  totalDiscountHalalas: number;
  totalPaidHalalas: number;
  outstandingHalalas: number;
  outstandingSar: string;
};

export type LiveSession = {
  id: string;
  schoolId: string;
  courseId: string;
  courseRunId?: string | null;
  visibleToIndividuals?: boolean;
  instructorId: string;
  deliverySource: LiveDeliverySource;
  deliveryException: boolean;
  scheduledAt: string;
  /** Reserved slot length in minutes; conflicts use the whole interval. */
  durationMinutes: number;
  startedAt?: string;
  endedAt?: string;
  status: LiveSessionStatus;
  /** State only: RTC details and recording keys stay server-side. */
  hasRecording: boolean;
  /** Present on start/end responses: result of automatic recording control. */
  recording?: RecordingAutomationResult;
  visibleSchoolIds: string[];
  course?: { id: string; title: string };
  courseRun?: { id: string; name: string } | null;
  instructor?: { id: string; name: string; specializations: string[] };
  school?: { id: string; name: string };
};

/** Per-row outcome of an atomic bulk schedule request. */
export type BulkLiveSessionResult = {
  index: number;
  ok: boolean;
  id?: string;
  error?: { code: string; message: string };
};

export type BulkLiveScheduleResult = {
  committed: boolean;
  total: number;
  succeeded: number;
  failed: number;
  results: BulkLiveSessionResult[];
};

/** Join grant minted by the server; only the URL and token are needed by the browser. */
export type LiveKitToken = {
  serverUrl: string;
  token: string;
  expiresAt: string;
  role: 'publisher' | 'subscriber';
  participantRole: string;
  canPublish: boolean;
  canSubscribe: boolean;
  credentialsConfigured: boolean;
};

/** Moderator-facing participation data; no LiveKit identity or token is exposed. */
export type LiveParticipantRole = 'HOST' | 'COHOST' | 'LEARNER';
export type LiveQuestionStatus = 'PENDING' | 'ANSWERED' | 'HIDDEN' | 'REMOVED';

export type LiveQuestion = {
  id: string;
  body: string;
  status: LiveQuestionStatus;
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
  author: { name: string };
  isMine: boolean;
};

export type LiveHand = { userId: string; name: string; raisedAt: string };

export type LiveAttendanceEntry = {
  userId: string;
  name: string;
  role: LiveParticipantRole;
  joinedAt: string;
  lastSeenAt: string;
  leftAt: string | null;
  removedAt: string | null;
  /** Device-scoped connection periods recorded from LiveKit webhooks. */
  intervals: Array<{ joinedAt: string; leftAt: string | null }>;
};

export type LiveActivityLessonOption = {
  lessonId: string;
  title: string;
  kind: string;
  participantMode: ParticipantMode;
};

export type LiveActivityLaunchView = {
  sessionId: string;
  lessonId: string;
  launchId: string;
  kind: ActivityKind;
  mode: 'LIVE';
  participantMode: ParticipantMode;
  launchedAt: string;
  closedAt: string | null;
  title: string;
  config: ActivityConfig;
  /** Answer-free aggregates are broadcast live; REST exposes them only to hosts. */
  summary?: LiveActivitySummary;
};

export type LiveSessionSummary = {
  participants: Array<{ role: LiveParticipantRole; count: number }>;
  questions: Array<{ status: LiveQuestionStatus; count: number }>;
  openHands: number;
};

/** Server-resolved stream source for the secure web player; no manual IDs or tokens. */
export type LivePlaybackSource = {
  url: string | null;
  kind: 'LIVE' | 'RECORDING' | null;
  mimeType: string | null;
};

/** Mirrors PublicRecordingState in server/src/modules/live/recording-control.service.ts. */
export type RecordingControlState = {
  status: EgressStatusName;
  phase: 'IDLE' | 'RECORDING' | 'PAUSED' | 'FINALIZING' | 'FINALIZED' | 'FAILED';
  startedAt: string;
  segmentCount: number;
  generation: number;
  stoppedAt?: string;
  finalKey?: string;
};

export type EgressStatusName =
  | 'NO_RECORDING'
  | 'EGRESS_STARTING'
  | 'EGRESS_ACTIVE'
  | 'EGRESS_ENDING'
  | 'EGRESS_COMPLETE'
  | 'EGRESS_FAILED'
  | 'EGRESS_ABORTED'
  | 'EGRESS_LIMIT_REACHED';

/** POST /live/sessions/:id/recording/start (also resumes a paused recording) */
export type RecordingStartResult = {
  status: 'started' | 'resumed' | 'already_active';
  state: RecordingControlState;
  requestId?: string;
};

/** POST /live/sessions/:id/recording/pause */
export type RecordingPauseResult = {
  status: 'paused' | 'already_paused';
  state: RecordingControlState;
  requestId?: string;
};

/** POST /live/sessions/:id/recording/stop */
export type RecordingStopResult = {
  status: 'stopped' | 'finalizing' | 'already_stopped';
  state: RecordingControlState;
  requestId?: string;
};

/** GET /live/sessions/:id/recording/status */
export type RecordingStatusResult = {
  status: EgressStatusName | 'no_recording';
  state: RecordingControlState;
  requestId: string;
  credentialsConfigured: boolean;
};

/** Automatic recording result returned by POST /live/sessions/:id/start|end. */
export type RecordingAutomationStatus =
  | 'started'
  | 'already_active'
  | 'stopped'
  | 'already_stopped'
  | 'no_recording'
  | 'skipped'
  | 'failed';

export type RecordingAutomationResult = {
  status: RecordingAutomationStatus;
  reason?: string;
  requestId?: string;
};

// ------------------------- 360 profiles ---------------------------------------

export type AccessDenialReason = 'NO_LICENSE' | 'OVER_CAPACITY' | 'NOT_ASSIGNED';

/** GET /profiles/me and /schools/:schoolId/profiles/students/:membershipId */
export type StudentProfile = {
  identity: {
    userId: string;
    membershipId: string;
    name: string;
    email: string;
    studentCode: string | null;
    status: 'ACTIVE' | 'INACTIVE';
    joinedAt: string;
    userJoinedAt: string;
    classGroup: { id: string; name: string } | null;
    school: { id: string; name: string; code: string };
  };
  summary: {
    assignedCourses: number;
    accessibleCourses: number;
    averageProgress: number;
    quizAttempts: number;
    submissions: number;
    attendedSessions: number;
  };
  courses: Array<{
    courseId: string;
    title: string;
    courseStatus: CourseStatus;
    assignment: { target: AssignmentTarget; className: string | null; dueAt: string | null } | null;
    license: {
      status: LicenseStatus;
      seats: number;
      used: number;
      remaining: number;
      expiresAt: string;
    } | null;
    access: { allowed: boolean; reason: AccessDenialReason | null; assigned: boolean };
    progress: {
      pct: number;
      completedLessons: number;
      totalLessons: number;
      updatedAt: string;
    } | null;
    quiz: { attempts: number; correct: number; totalScore: number; averageScore: number };
  }>;
  submissions: Array<{
    id: string;
    lessonTitle: string;
    courseTitle: string;
    courseId: string;
    status: SubmissionStatus;
    points: number | null;
    maxPoints: number | null;
    feedback: string | null;
    submittedAt: string;
    gradedAt: string | null;
  }>;
  liveSessions: Array<{
    id: string;
    status: LiveSessionStatus;
    scheduledAt: string;
    startedAt: string | null;
    endedAt: string | null;
    deliverySource: LiveDeliverySource;
    hasRecording: boolean;
    hasAttendance: boolean;
    attendance: { joinedAt: string; lastSeenAt: string; leftAt: string | null } | null;
    course: { title: string };
  }>;
  activity: Array<{
    at: string;
    type: 'ATTEMPT' | 'SUBMISSION' | 'ATTENDANCE' | 'PROGRESS';
    label: string;
  }>;
};

/** GET /schools/:schoolId/profiles/school */
export type SchoolProfile = {
  school: {
    id: string;
    name: string;
    code: string;
    vatNumber?: string | null;
    address?: string | null;
    contactName?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    status: SchoolStatus;
    primaryAdminMembershipId?: string | null;
    liveDeliveryMode: LiveDeliveryMode;
    createdAt: string;
    counts: { memberships: number; licenses: number; invoices: number; liveSessions: number };
  };
  stats: {
    students: number;
    staff: number;
    activeStudents: number;
    classes: number;
    activeLicenses: number;
    seats: number;
    seatsUsed: number;
    totalInvoicedHalalas: number;
    totalPaidHalalas: number;
    outstandingHalalas: number;
  };
  members: Array<{
    membershipId: string;
    userId: string;
    name: string;
    email: string;
    role: SchoolRole;
    status: 'ACTIVE' | 'INACTIVE';
    studentCode: string | null;
    classGroup: { id: string; name: string } | null;
    joinedAt: string;
    isPrimary?: boolean;
  }>;
  classes: Array<{ id: string; name: string; grade: string | null; studentCount: number }>;
  licenses: Array<{
    id: string;
    course: { id: string; title: string };
    complimentary: boolean;
    status: LicenseStatus;
    seats: number;
    used: number;
    remaining: number;
    periodMonths: number;
    activatedAt: string | null;
    expiresAt: string;
  }>;
  assignments: Array<{
    id: string;
    course: { id: string; title: string };
    target: AssignmentTarget;
    className: string | null;
    studentName: string | null;
    dueAt: string | null;
    createdAt: string;
  }>;
  billing: {
    invoices: Array<{
      id: string;
      number: string;
      status: InvoiceStatus;
      totalHalalas: number;
      paidAmountHalalas: number;
      vatAmountHalalas: number;
      issuedAt: string | null;
      dueAt: string | null;
      createdAt: string;
    }>;
  };
  liveSessions: Array<{
    id: string;
    status: LiveSessionStatus;
    scheduledAt: string;
    startedAt: string | null;
    endedAt: string | null;
    deliverySource: LiveDeliverySource;
    hasRecording: boolean;
    course: { title: string };
    _count: { attendance: number };
  }>;
  activity: Array<{
    id: string;
    action: string;
    targetType: string;
    actorName: string;
    createdAt: string;
  }>;
  documents: SchoolDocument[];
  internalNotes: SchoolInternalNote[];
};

// --------------------------- audit + monitoring -----------------------------

/** GET /audit — metadata is an allowlist of non-sensitive scalar values. */
export type AuditLogDto = {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  actorId: string;
  actorName: string;
  schoolId: string | null;
  createdAt: string;
  metadata: Record<string, string | number | boolean>;
};

export type AuditLogQuery = {
  page?: number;
  pageSize?: number;
  from?: string;
  to?: string;
  actorId?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  schoolId?: string;
};

/** GET /monitoring — owner-only counts; no payloads or configuration secrets. */
export type MonitoringStatus = {
  timestamp: string;
  scheduler: {
    intervalMs: number;
    announcements: {
      SCHEDULED: number;
      SENDING: number;
      SENT: number;
      CANCELLED: number;
    };
    staleSending: number;
    outboxPending: number;
    outboxRetries: number;
  };
  recovery: { expiredLicenses: number; expiredContracts: number };
};
