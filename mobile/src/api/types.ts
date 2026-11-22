export type GlobalRole = 'PLATFORM_OWNER' | 'PLATFORM_INSTRUCTOR' | 'NONE';
export type SchoolRole = 'SCHOOL_ADMIN' | 'SCHOOL_TEACHER' | 'STUDENT';
export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type LiveSessionStatus = 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
export type LiveDeliverySource = 'PLATFORM' | 'SCHOOL';

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  globalRole: GlobalRole;
  schoolId?: string;
  schoolRole?: SchoolRole;
};

export type Session = {
  accessToken: string;
  refreshToken: string;
  user: SessionUser;
};

export type Me = SessionUser & {
  memberships: Array<{
    schoolId: string;
    role: SchoolRole;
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
};

export type Lesson = {
  id: string;
  title: string;
  content?: string | null;
  type: 'VIDEO' | 'LIVE_RECORDING';
  videoKey?: string;
  durationSeconds?: number;
  questions: Question[];
};

export type Module = { id: string; title: string; order: number; lessons: Lesson[] };
export type CourseDetail = Course & { modules: Module[] };

export type QuizResult = {
  totalQuestions: number;
  correctAnswers: number;
  totalPoints: number;
  earnedPoints: number;
  scorePercent: number;
  results: boolean[];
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

export type MyQuiz = {
  id: string;
  title: string;
  courseId: string;
  courseTitle: string;
  moduleId: string;
  moduleTitle: string;
  questionCount: number;
};

export type LiveSession = {
  id: string;
  courseId: string;
  instructorId: string;
  deliverySource: LiveDeliverySource;
  deliveryException: boolean;
  scheduledAt: string;
  status: LiveSessionStatus;
  agoraChannel: string;
  course?: { id: string; title: string };
  instructor?: { id: string; name: string };
  school?: { id: string; name: string };
};

export type LivePlaybackSource = {
  url: string | null;
  kind: 'LIVE' | 'RECORDING' | null;
  mimeType: string | null;
};

export type RtcToken = {
  token: string;
  uid: number;
  channel: string;
  appId: string;
  role: 'publisher' | 'subscriber';
  expiresAt: string;
  credentialsConfigured: boolean;
};
