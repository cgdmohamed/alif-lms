import type {
  ActivityConfig,
  LiveActivityInfo,
  LiveActivitySummary,
} from '@alif/activities';

/** `NONE` is a compatibility placeholder; staff roles are held as a list on the server. */
export type GlobalRole =
  | 'PLATFORM_OWNER'
  | 'PLATFORM_OPERATIONS'
  | 'PLATFORM_CONTENT_MANAGER'
  | 'PLATFORM_FINANCE'
  | 'PLATFORM_INSTRUCTOR'
  | 'NONE';
export type SchoolRole = 'SCHOOL_ADMIN' | 'SCHOOL_TEACHER' | 'STUDENT';
export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type LessonKind = 'LESSON' | 'QUIZ' | 'ASSIGNMENT' | 'ACTIVITY';
export type LessonType = 'VIDEO' | 'TEXT' | 'LIVE_RECORDING' | 'LIVE';
export type SubmissionType = 'TEXT' | 'FILE' | 'BOTH';
export type SubmissionStatus = 'SUBMITTED' | 'GRADED' | 'RETURNED';
export type LiveSessionStatus = 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
export type LiveDeliverySource = 'PLATFORM' | 'SCHOOL';

/** Mirrors the server's notification enums; the catch-all keeps new server types safe. */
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
  | 'MESSAGE_NEW'
  | (string & {});

export type NotificationCategory =
  | 'LIVE'
  | 'LEARNING'
  | 'BILLING'
  | 'ACCESS'
  | 'ACCOUNT'
  | 'SCHOOL'
  | 'MESSAGE'
  | (string & {});

/** Route hints contain ids only — never credentials or storage keys. */
export type NotificationRouteHint = {
  tab?: string;
  key?: string;
  tabKey?: string;
  sessionId?: string;
  schoolId?: string;
  courseId?: string;
  lessonId?: string;
  assignmentId?: string;
  studentId?: string;
  accessRequestId?: string;
  invoiceId?: string;
  licenseId?: string;
  membershipId?: string;
  [key: string]: unknown;
};

export type NotificationPayload = {
  route?: NotificationRouteHint;
  [key: string]: unknown;
} | null;

export type NotificationDto = {
  id: string;
  type: NotificationType;
  category: NotificationCategory;
  title: string;
  body: string;
  payload: NotificationPayload;
  readAt: string | null;
  createdAt: string;
  schoolId: string | null;
};

/** Cursor page returned by GET /notifications. */
export type NotificationPage = { items: NotificationDto[]; nextCursor: string | null };

export type PushPlatform = 'WEB' | 'EXPO' | 'IOS' | 'ANDROID';
export type PushSubscriptionSummary = {
  id: string;
  platform: PushPlatform;
  createdAt: string;
};

/** Envelope emitted on /ws (notification:new/read/unread-count). */
export type RealtimeEvent<T = unknown> = {
  id: string;
  type: string;
  data: T;
  createdAt: string;
};

/** Envelope returned by the server's paginated list endpoints. */
export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  /** Compatibility primary role; `globalRoles` is the source of truth for staff. */
  globalRole: GlobalRole;
  /** Predefined role links; older tokens/clients may omit it. */
  globalRoles?: GlobalRole[];
  schoolId?: string;
  schoolRole?: SchoolRole;
  /** Present on individual (B2C) learner sessions only (PR-4). */
  scope?: 'individual';
  /** The learner profile this session acts for (individual sessions only). */
  learnerProfileId?: string;
};

export type Session = {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
};

export type Me = SessionUser & {
  /** Static permission codes computed from `globalRoles`; absent on older servers. */
  permissions?: string[];
  memberships: Array<{
    schoolId: string;
    role: SchoolRole;
    studentCode?: string | null;
    school: { name: string; code: string; liveDeliveryMode: string };
  }>;
};

export type Course = {
  id: string;
  title: string;
  description?: string;
  coverUrl?: string;
  status: CourseStatus;
  _count?: { modules: number };
};

export type Question = {
  id: string;
  prompt: string;
  options: string[];
  points: number;
  order: number;
  /** Reusable activity definition; the private answer spec is never serialized. */
  activityKind?: string | null;
  activityConfig?: unknown;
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
  durationSeconds?: number;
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
  achievements?: Achievement[];
  id: string;
  lessonId: string;
  text?: string | null;
  fileName?: string | null;
  status: SubmissionStatus;
  isLate?: boolean;
  points?: number | null;
  feedback?: string | null;
  submittedAt: string;
  gradedAt?: string | null;
};

export type Module = { id: string; title: string; order: number; lessons: Lesson[] };
export type Achievement = { key: string; earnedAt: string; courseTitle: string | null };
export type CourseLearningProgress = {
  completedLessonIds: string[];
  completableLiveLessonIds: string[];
  progress: { pct: number; completedLessons: number; totalLessons: number; updatedAt: string | null } | null;
};
export type CourseDetail = Course & { modules: Module[]; learningProgress?: CourseLearningProgress };

export type ActivityResult = {
  achievements?: Achievement[];
  runId: string;
  mode: 'QUIZ' | 'PRACTICE' | 'LIVE';
  resultStatus: 'GRADED' | 'PENDING' | 'POLL' | 'UNANSWERED' | 'INVALID';
  score: number;
  maxScore: number;
  scorePercent: number | null;
  totalItems: number;
  answeredItems: number;
  correctItems: number;
  items: Array<{
    ordinal: number;
    correct: boolean;
    pointsEarned: number;
    pointsPossible: number;
    status: string;
  }>;
  completedAt?: string;
};

export type QuizResultItem = {
  ordinal: number;
  prompt: string | null;
  correct: boolean;
  selectedAnswer: string | null;
  correctAnswer: string | null;
  selectedIndex: number | null;
  correctIndex: number | null;
  pointsEarned: number;
  pointsPossible: number;
  status: string;
};

export type QuizResult = {
  achievements?: Achievement[];
  runId?: string;
  mode?: 'QUIZ' | 'PRACTICE' | 'LIVE';
  resultStatus?: 'GRADED' | 'PENDING' | 'POLL' | 'UNANSWERED' | 'INVALID';
  attemptNumber?: number;
  completedAt?: string;
  totalQuestions: number;
  correctAnswers: number;
  totalPoints: number;
  earnedPoints: number;
  scorePercent: number;
  results: boolean[];
  questionResults?: QuizResultItem[];
};

export type CourseAccess = { allowed: boolean; license: null | { expiresAt: string; seats: number } };

export type AssignmentTarget = 'CLASS' | 'STUDENT';

export type MyAssignment = {
  id: string;
  schoolId: string;
  courseId: string;
  target: AssignmentTarget;
  classGroupId?: string | null;
  studentId?: string | null;
  dueAt?: string | null;
  createdAt: string;
  course: { id: string; title: string; status: CourseStatus };
  classGroup?: { id: string; name: string } | null;
};

export type MyCourseAssignment = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  moduleId: string;
  moduleTitle: string;
  dueAt: string | null;
  maxPoints: number | null;
  submissionStatus: 'SUBMITTED' | 'GRADED' | 'RETURNED' | null;
};

export type MyQuiz = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  moduleId: string;
  moduleTitle: string;
  questionCount: number;
  activityKind?: string | null;
  latestResult?: { resultStatus: ActivityResult['resultStatus']; scorePercent: number | null } | null;
};

export type LiveSession = {
  id: string;
  courseId: string;
  instructorId: string;
  deliverySource: LiveDeliverySource;
  deliveryException: boolean;
  scheduledAt: string;
  /** Reserved slot length in minutes; conflicts use the whole interval. */
  durationMinutes: number;
  startedAt?: string;
  endedAt?: string;
  status: LiveSessionStatus;
  /** State only: room names and recording keys stay server-side. */
  hasRecording: boolean;
  course?: { id: string; title: string };
  instructor?: { id: string; name: string; specializations: string[] };
  school?: { id: string; name: string };
};

export type LiveActivityLaunchView = LiveActivityInfo & {
  title: string;
  config: ActivityConfig;
  closedAt: string | null;
  /** Answer-free aggregate results broadcast to session attendees; optional on REST current-activity responses. */
  summary?: LiveActivitySummary;
};

export type LivePlaybackSource = {
  url: string | null;
  kind: 'LIVE' | 'RECORDING' | null;
  mimeType: string | null;
};

/** Room credentials issued by the server; no room name or participant identity is exposed. */
export type RtcToken = {
  serverUrl: string;
  token: string;
  expiresAt: string;
  role: 'publisher' | 'subscriber';
  /** Server-derived room role; the client never chooses it. */
  participantRole: 'HOST' | 'COHOST' | 'LEARNER';
  canPublish: boolean;
  canSubscribe: boolean;
  credentialsConfigured: boolean;
};

export type LiveQuestion = {
  id: string;
  body: string;
  status: 'PENDING' | 'ANSWERED' | 'HIDDEN' | 'REMOVED';
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
  author: { name: string };
  isMine: boolean;
};

export type LiveHand = { userId: string; name: string; raisedAt: string };

export type LiveSummary = {
  participants: Array<{ role: 'HOST' | 'COHOST' | 'LEARNER'; count: number }>;
  questions: Array<{ status: LiveQuestion['status']; count: number }>;
  openHands: number;
};

export type AccessDenialReason = 'NO_LICENSE' | 'OVER_CAPACITY' | 'NOT_ASSIGNED';

/** GET /profiles/me — the student's own 360 profile. Raw keys/tokens never leave the API. */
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
  achievements?: Achievement[];
  completionHistoryAsOf?: string;
  completionHistory?: Array<{ day: string; count: number }>;
  courses: Array<{
    courseId: string;
    completedLessonIds?: string[];
    title: string;
    courseStatus: CourseStatus;
    assignment: { target: 'CLASS' | 'STUDENT'; className: string | null; dueAt: string | null } | null;
    license: {
      status: 'PENDING' | 'ACTIVE' | 'EXPIRED';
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
