import { AlertCircle, Ban, CalendarClock, CheckCircle2, Clock3, FileText, Hourglass, Play, Radio, XCircle } from 'lucide-react';
import type {
  AccountLoginMethod,
  CourseRunStatus,
  InvoiceStatus,
  LiveSessionStatus,
  Member,
} from '../api/types';

/** One semantic status registry: every status has one Arabic label, tone and (where useful) icon. */
export type StatusTone = 'neutral' | 'success' | 'info' | 'warning' | 'danger';

export type StatusEntry = {
  label: string;
  tone: StatusTone;
  icon?: typeof Radio;
  description?: string;
};

const REGISTRY = {
  live: {
    SCHEDULED: { label: 'مجدول', tone: 'info', icon: CalendarClock, description: 'لقاء لم يبدأ بعد' },
    LIVE: { label: 'مباشر', tone: 'danger', icon: Radio, description: 'اللقاء جارٍ الآن' },
    ENDED: { label: 'منتهي', tone: 'neutral', icon: CheckCircle2, description: 'انتهى اللقاء' },
    CANCELLED: { label: 'ملغي', tone: 'neutral', icon: Ban, description: 'أُلغي اللقاء' },
  },
  recording: {
    started: { label: 'تم بدء التسجيل', tone: 'success', icon: Play },
    resumed: { label: 'تم استئناف التسجيل', tone: 'success', icon: Play },
    already_active: { label: 'التسجيل كان يعمل بالفعل', tone: 'success', icon: Play },
    paused: { label: 'تم إيقاف التسجيل مؤقتاً', tone: 'warning', icon: Hourglass },
    already_paused: { label: 'التسجيل موقف بالفعل', tone: 'warning', icon: Hourglass },
    stopped: { label: 'تم إيقاف التسجيل', tone: 'neutral', icon: CheckCircle2 },
    finalizing: { label: 'جارٍ تجهيز التسجيل النهائي', tone: 'info', icon: Hourglass },
    already_stopped: { label: 'التسجيل كان موقفاً بالفعل', tone: 'neutral', icon: CheckCircle2 },
    no_recording: { label: 'لا يوجد تسجيل نشط', tone: 'neutral', icon: Ban },
    NO_RECORDING: { label: 'لا يوجد تسجيل نشط', tone: 'neutral', icon: Ban },
    skipped: { label: 'تم تخطي التسجيل التلقائي', tone: 'warning', icon: AlertCircle },
    failed: { label: 'تعذر التسجيل التلقائي', tone: 'danger', icon: XCircle },
    EGRESS_STARTING: { label: 'جارٍ بدء التسجيل', tone: 'info', icon: Hourglass },
    EGRESS_ACTIVE: { label: 'التسجيل نشط', tone: 'success', icon: Play },
    EGRESS_ENDING: { label: 'جارٍ إيقاف التسجيل', tone: 'info', icon: Hourglass },
    EGRESS_COMPLETE: { label: 'اكتمل التسجيل', tone: 'success', icon: CheckCircle2 },
    EGRESS_FAILED: { label: 'فشل التسجيل', tone: 'danger', icon: XCircle },
    EGRESS_ABORTED: { label: 'أُلغي التسجيل', tone: 'warning', icon: Ban },
    EGRESS_LIMIT_REACHED: { label: 'السعة غير متاحة حالياً', tone: 'warning', icon: AlertCircle },
  },
  invoice: {
    DRAFT: { label: 'مسودة', tone: 'neutral', icon: FileText },
    AWAITING_TRANSFER: { label: 'بانتظار التحويل', tone: 'info', icon: Hourglass },
    PARTIAL: { label: 'جزئي', tone: 'warning', icon: Clock3 },
    PAID: { label: 'مدفوع', tone: 'success', icon: CheckCircle2 },
    VOID: { label: 'ملغي', tone: 'danger', icon: Ban },
  },
  accessRequest: {
    PENDING: { label: 'قيد المراجعة', tone: 'warning', icon: Clock3 },
    FULFILLED: { label: 'تمت التلبية', tone: 'success', icon: CheckCircle2 },
    DISMISSED: { label: 'مرفوض', tone: 'danger', icon: XCircle },
  },
  member: {
    ACTIVE: { label: 'نشط', tone: 'success', icon: CheckCircle2 },
    INACTIVE: { label: 'غير نشط', tone: 'neutral', icon: Ban },
  },
  contract: {
    DRAFT: { label: 'مسودة', tone: 'neutral', icon: Clock3 },
    APPROVED: { label: 'معتمد', tone: 'info', icon: CheckCircle2 },
    ACTIVE: { label: 'ساري', tone: 'success', icon: CheckCircle2 },
    EXPIRED: { label: 'منتهي', tone: 'warning', icon: AlertCircle },
    TERMINATED: { label: 'منهي', tone: 'danger', icon: AlertCircle },
  },
  license: {
    ACTIVE: { label: 'ساري', tone: 'success', icon: CheckCircle2 },
    PENDING: { label: 'قيد الانتظار', tone: 'warning', icon: Clock3 },
    EXPIRED: { label: 'منتهي', tone: 'warning', icon: AlertCircle },
  },
  school: {
    ACTIVE: { label: 'نشط', tone: 'success', icon: CheckCircle2 },
    SUSPENDED: { label: 'موقوف', tone: 'danger', icon: Ban },
    CLOSED: { label: 'مغلق', tone: 'neutral', icon: Ban },
  },
  submission: {
    SUBMITTED: { label: 'قيد المراجعة', tone: 'info', icon: Clock3 },
    GRADED: { label: 'مُقيّم', tone: 'success', icon: CheckCircle2 },
    RETURNED: { label: 'مُعاد', tone: 'neutral', icon: AlertCircle },
  },
  course: {
    DRAFT: { label: 'مسودة', tone: 'neutral', icon: FileText },
    PUBLISHED: { label: 'منشورة', tone: 'success', icon: CheckCircle2 },
    ARCHIVED: { label: 'مؤرشفة', tone: 'neutral', icon: Ban },
  },
  assignmentTarget: {
    CLASS: { label: 'صف', tone: 'info' },
    STUDENT: { label: 'طالب', tone: 'neutral' },
  },
  courseRun: {
    DRAFT: { label: 'مسودة', tone: 'neutral', icon: FileText, description: 'مجموعة لم تُفعّل بعد' },
    ACTIVE: { label: 'نشطة', tone: 'success', icon: CheckCircle2, description: 'مجموعة جارية' },
    COMPLETED: { label: 'مكتملة', tone: 'info', icon: CheckCircle2, description: 'اكتملت المجموعة' },
    CANCELLED: { label: 'ملغية', tone: 'danger', icon: Ban, description: 'أُلغيت المجموعة' },
  },
} as const satisfies Record<string, Record<string, StatusEntry>>;

export const STATUS_REGISTRY = REGISTRY;

export type StatusDomain = keyof typeof REGISTRY;

/** Resolves a status from its domain first, then from any other domain as a fallback. */
export function statusInfo(status: string, domain?: StatusDomain): StatusEntry {
  if (domain && status in REGISTRY[domain]) return REGISTRY[domain][status as never];
  for (const group of Object.values(REGISTRY)) {
    if (status in group) return group[status as never] as StatusEntry;
  }
  return { label: status, tone: 'neutral' };
}

export function statusLabel(status: string, domain?: StatusDomain): string {
  return statusInfo(status, domain).label;
}

/** Arabic labels for enum values that appear in admin badges and select fields. */
export const LIVE_STATUS_LABELS: Record<LiveSessionStatus, string> = {
  SCHEDULED: statusInfo('SCHEDULED', 'live').label,
  LIVE: statusInfo('LIVE', 'live').label,
  ENDED: statusInfo('ENDED', 'live').label,
  CANCELLED: statusInfo('CANCELLED', 'live').label,
};

export const COURSE_RUN_STATUS_LABELS: Record<CourseRunStatus, string> = {
  DRAFT: statusInfo('DRAFT', 'courseRun').label,
  ACTIVE: statusInfo('ACTIVE', 'courseRun').label,
  COMPLETED: statusInfo('COMPLETED', 'courseRun').label,
  CANCELLED: statusInfo('CANCELLED', 'courseRun').label,
};

export const MEMBER_STATUS_LABELS: Record<Member['status'], string> = {
  ACTIVE: statusInfo('ACTIVE', 'member').label,
  INACTIVE: statusInfo('INACTIVE', 'member').label,
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT: statusInfo('DRAFT', 'invoice').label,
  AWAITING_TRANSFER: statusInfo('AWAITING_TRANSFER', 'invoice').label,
  PARTIAL: statusInfo('PARTIAL', 'invoice').label,
  PAID: statusInfo('PAID', 'invoice').label,
  VOID: statusInfo('VOID', 'invoice').label,
};

export const LOGIN_METHOD_LABELS: Record<AccountLoginMethod, string> = {
  PASSWORD: 'إيميل وكلمة مرور',
  STUDENT_CODE: 'رمز الطالب',
  UNKNOWN: 'غير محدد',
};
