import type { AccountLoginMethod, InvoiceStatus, LiveSessionStatus, Member } from '../api/types';

/** Arabic labels for enum values that appear in admin badges. */
export const LIVE_STATUS_LABELS: Record<LiveSessionStatus, string> = {
  SCHEDULED: 'مجدول',
  LIVE: 'مباشر',
  ENDED: 'منتهي',
  CANCELLED: 'ملغي',
};

export const MEMBER_STATUS_LABELS: Record<Member['status'], string> = {
  ACTIVE: 'نشط',
  INACTIVE: 'غير نشط',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT: 'مسودة',
  AWAITING_TRANSFER: 'بانتظار التحويل',
  PARTIAL: 'جزئي',
  PAID: 'مدفوع',
  VOID: 'ملغي',
};

export const LOGIN_METHOD_LABELS: Record<AccountLoginMethod, string> = {
  PASSWORD: 'إيميل وكلمة مرور',
  STUDENT_CODE: 'رمز الطالب',
  UNKNOWN: 'غير محدد',
};
