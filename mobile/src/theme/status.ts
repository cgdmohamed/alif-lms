import type { IconName } from '../components/icons';

export type StatusTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

export type StatusInfo = {
  label: string;
  tone: StatusTone;
  icon: IconName;
  /** Read by assistive tech so status is never conveyed by color alone. */
  description: string;
};

const entry = (label: string, tone: StatusTone, icon: IconName, description: string): StatusInfo => ({
  label,
  tone,
  icon,
  description,
});

/** Single Arabic status registry shared by all student screens. */
export const STATUS_REGISTRY: Record<string, StatusInfo> = {
  SCHEDULED: entry('قريباً', 'info', 'clock', 'لقاء مجدول لم يبدأ بعد'),
  LIVE: entry('مباشر الآن', 'danger', 'live', 'اللقاء جارٍ الآن'),
  ENDED: entry('انتهت', 'neutral', 'check', 'انتهى اللقاء'),
  CANCELLED: entry('ملغية', 'danger', 'close', 'أُلغي اللقاء'),
  ACTIVE: entry('نشط', 'success', 'check', 'الحساب أو الترخيص نشط'),
  INACTIVE: entry('غير نشط', 'neutral', 'close', 'الحساب أو الترخيص غير نشط'),
  PENDING: entry('قيد الانتظار', 'warning', 'clock', 'بانتظار المراجعة'),
  EXPIRED: entry('منتهي', 'danger', 'warning', 'انتهت صلاحيته'),
  SUBMITTED: entry('مُسلَّم', 'info', 'send', 'تم تسليمه وهو قيد المراجعة'),
  GRADED: entry('مُقيَّم', 'success', 'trophy', 'تم تقييمه'),
  RETURNED: entry('مُعاد', 'warning', 'refresh', 'أُعيد للمراجعة'),
  POLL: entry('مشاركة', 'info', 'question', 'تم تسجيل المشاركة'),
  UNANSWERED: entry('لم يُجب', 'warning', 'question', 'هناك أسئلة لم تُجب'),
  INVALID: entry('غير صالح', 'danger', 'error', 'النتيجة غير صالحة'),
  OVERDUE: entry('متأخر', 'danger', 'clock', 'انتهى الموعد المحدد'),
  CLOSED: entry('مغلق', 'neutral', 'lock', 'غير متاح للتسليم'),
  ATTEMPT: entry('اختبار', 'info', 'quiz', 'محاولة اختبار'),
  SUBMISSION: entry('تسليم', 'info', 'assignment', 'تسليم تكليف'),
  ATTENDANCE: entry('حضور لقاء', 'info', 'live', 'سجل حضور لقاء'),
  PROGRESS: entry('تقدّم', 'primary', 'course', 'تقدّم في الدورة'),
  AVAILABLE: entry('متاح', 'success', 'check', 'متاح لك'),
  BLOCKED: entry('ممنوع', 'danger', 'error', 'غير متاح لك'),
  NO_LICENSE: entry('لا يوجد ترخيص', 'danger', 'warning', 'لا يوجد ترخيص للدورة'),
  OVER_CAPACITY: entry('المقاعد مكتملة', 'warning', 'warning', 'اكتملت مقاعد الترخيص'),
  NOT_ASSIGNED: entry('غير مُسند', 'neutral', 'info', 'لم تُسند الدورة إليك'),
};

export function statusInfo(value?: string | null): StatusInfo {
  if (!value) return entry('—', 'neutral', 'info', 'لا توجد حالة معروفة');
  return STATUS_REGISTRY[value] ?? entry(value, 'neutral', 'info', `الحالة: ${value}`);
}
