import {
  NotificationCategory,
  NotificationType,
  type Assignment,
  type CourseAccessRequest,
  type Installment,
  type Invoice,
  type License,
  type LiveSession,
  type SchoolMembership,
  type Submission,
} from '@prisma/client';
import { withSystem } from '../../db.js';
import { getSeatUsage } from '../billing/license-access.service.js';
import { getDirectSchoolId } from '../individuals/direct-school.js';
import { activeEntitlementWindow } from '../individuals/individual-access.provider.js';
import { formatSar } from '../../utils/money.js';
import { notifyPlatformOwners, notifySchoolRoles, notifyUsers } from './notification.service.js';
import type { NotificationInput } from './notification.service.js';

type LiveSessionLike = Pick<
  LiveSession,
  'id' | 'schoolId' | 'courseId' | 'courseRunId' | 'instructorId' | 'deliverySource' | 'scheduledAt' | 'visibleSchoolIds' | 'visibleToIndividuals'
>;
type AssignmentLike = Pick<
  Assignment,
  'id' | 'schoolId' | 'courseId' | 'target' | 'classGroupId' | 'studentId' | 'dueAt'
>;
type SubmissionLike = Pick<Submission, 'id' | 'lessonId' | 'studentId' | 'submittedAt' | 'points' | 'gradedAt'> & {
  schoolId: string;
};
type AccessRequestLike = Pick<
  CourseAccessRequest,
  'id' | 'schoolId' | 'courseId' | 'requestedById' | 'status'
>;
type InvoiceLike = Pick<Invoice, 'id' | 'schoolId' | 'number' | 'totalHalalas' | 'dueAt'>;
type InstallmentLike = Pick<Installment, 'id' | 'schoolId' | 'invoiceId' | 'amountHalalas' | 'dueAt'>;
type LicenseLike = Pick<License, 'id' | 'schoolId' | 'courseId' | 'expiresAt'>;
type ContractLike = { id: string; schoolId: string; number: string; endDate: Date };
type MembershipLike = Pick<SchoolMembership, 'id' | 'userId' | 'schoolId'>;

function visibleSchools(session: LiveSessionLike): string[] {
  const value = session.visibleSchoolIds;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  return [];
}

async function liveAudience(session: LiveSessionLike): Promise<string[]> {
  const directSchoolId = await getDirectSchoolId();
  return withSystem(async (tx) => {
    const schoolIds = [session.schoolId, ...visibleSchools(session)].filter((id) => id !== directSchoolId);
    const members = await tx.schoolMembership.findMany({
      where: { schoolId: { in: schoolIds }, status: 'ACTIVE' },
      select: { userId: true, role: true, schoolId: true },
    });
    let groupStudents: Set<string> | undefined;
    if (session.courseRunId) {
      const usage = await getSeatUsage(tx, session.schoolId, session.courseId);
      const roster = usage && usage.used <= usage.seats ? await tx.courseRunMember.findMany({
        where: { courseRunId: session.courseRunId, studentId: { in: usage.studentIds } },
        select: { studentId: true },
      }) : [];
      groupStudents = new Set(roster.map(({ studentId }) => studentId));
    }
    const ids = members
      .filter((member) => !groupStudents || member.role !== 'STUDENT' ||
        (member.schoolId === session.schoolId && groupStudents.has(member.userId)))
      .map((member) => member.userId);
    if (session.visibleToIndividuals && !session.courseRunId) {
      const learners = await tx.learnerProfile.findMany({
        where: { userId: { not: null }, entitlements: { some: { courseId: session.courseId, ...activeEntitlementWindow() } } },
        select: { userId: true },
      });
      for (const { userId } of learners) if (userId) ids.push(userId);
    }
    ids.push(session.instructorId);
    if (session.deliverySource === 'PLATFORM') {
      const owners = await tx.user.findMany({
        where: { globalRole: 'PLATFORM_OWNER' },
        select: { id: true },
      });
      ids.push(...owners.map((owner) => owner.id));
    }
    return ids;
  });
}

async function assignmentStudents(assignment: AssignmentLike): Promise<string[]> {
  if (assignment.target === 'STUDENT') {
    return assignment.studentId ? [assignment.studentId] : [];
  }
  if (!assignment.classGroupId) return [];
  return withSystem(async (tx) => {
    const members = await tx.schoolMembership.findMany({
      where: {
        classGroupId: assignment.classGroupId,
        schoolId: assignment.schoolId,
        status: 'ACTIVE',
        role: 'STUDENT',
      },
      select: { userId: true },
    });
    return members.map((member) => member.userId);
  });
}

async function courseTitle(courseId: string) {
  const course = await withSystem((tx) =>
    tx.course.findUnique({ where: { id: courseId }, select: { title: true } }),
  );
  return course?.title ?? 'دورة';
}

async function schoolName(schoolId: string) {
  const school = await withSystem((tx) =>
    tx.school.findUnique({ where: { id: schoolId }, select: { name: true } }),
  );
  return school?.name ?? 'المدرسة';
}

async function userName(userId: string) {
  const user = await withSystem((tx) =>
    tx.user.findUnique({ where: { id: userId }, select: { name: true } }),
  );
  return user?.name ?? 'مستخدم';
}

export async function notifyLiveSessionCreated(session: LiveSessionLike) {
  const title = await courseTitle(session.courseId);
  await notifyUsers(await liveAudience(session), {
    type: NotificationType.LIVE_SCHEDULED,
    category: NotificationCategory.LIVE,
    title: 'لقاء جديد في جدولك',
    body: `تم جدولة لقاء «${title}».`,
    schoolId: session.schoolId,
    dedupeKey: `live:${session.id}:scheduled`,
    payload: {
      route: { tab: 'live', sessionId: session.id, schoolId: session.schoolId },
      sessionId: session.id,
      courseId: session.courseId,
      scheduledAt: session.scheduledAt.toISOString(),
    },
  });
}

export async function notifyLiveSessionUpdated(session: LiveSessionLike) {
  await notifyUsers(await liveAudience(session), {
    type: NotificationType.LIVE_UPDATED,
    category: NotificationCategory.LIVE,
    title: 'تم تحديث موعد لقاء',
    body: 'تم تعديل تفاصيل أحد لقاءاتك القادمة.',
    schoolId: session.schoolId,
    payload: {
      route: { tab: 'live', sessionId: session.id, schoolId: session.schoolId },
      sessionId: session.id,
      scheduledAt: session.scheduledAt.toISOString(),
    },
  });
}

export async function notifyLiveSessionCancelled(session: LiveSessionLike) {
  await notifyUsers(await liveAudience(session), {
    type: NotificationType.LIVE_CANCELLED,
    category: NotificationCategory.LIVE,
    title: 'تم إلغاء لقاء',
    body: 'أُلغي أحد اللقاءات المجدولة.',
    schoolId: session.schoolId,
    payload: {
      route: { tab: 'live', sessionId: session.id, schoolId: session.schoolId },
      sessionId: session.id,
    },
  });
}

export async function notifyLiveSessionStarting(session: LiveSessionLike) {
  const title = await courseTitle(session.courseId);
  await notifyUsers(await liveAudience(session), {
    type: NotificationType.LIVE_STARTING,
    category: NotificationCategory.LIVE,
    title: 'اللقاء يبدأ قريباً',
    body: `لقاء «${title}» يبدأ خلال دقائق.`,
    schoolId: session.schoolId,
    dedupeKey: `live:${session.id}:starting:${session.scheduledAt.toISOString()}`,
    payload: {
      route: { tab: 'live', sessionId: session.id, schoolId: session.schoolId },
      sessionId: session.id,
    },
  });
}

export async function notifyRecordingReady(sessionId: string) {
  const session = await withSystem((tx) => tx.liveSession.findUnique({ where: { id: sessionId } }));
  if (!session) return;
  await notifyUsers(await liveAudience(session), {
    type: NotificationType.RECORDING_READY,
    category: NotificationCategory.LIVE,
    title: 'تسجيل اللقاء متاح',
    body: 'أُضيف تسجيل اللقاء إلى الدورة.',
    schoolId: session.schoolId,
    dedupeKey: `recording:${sessionId}:ready`,
    payload: {
      route: { tab: 'live', sessionId, schoolId: session.schoolId },
      sessionId,
      courseId: session.courseId,
    },
  });
}

export async function notifyAssignmentCreated(assignment: AssignmentLike) {
  const title = await courseTitle(assignment.courseId);
  await notifyUsers(await assignmentStudents(assignment), {
    type: NotificationType.ASSIGNMENT_CREATED,
    category: NotificationCategory.LEARNING,
    title: 'تكليف جديد',
    body: `أُضيف تكليف جديد في دورة «${title}».`,
    schoolId: assignment.schoolId,
    dedupeKey: `assignment:${assignment.id}:created`,
    payload: {
      route: { tab: 'course', courseId: assignment.courseId, assignmentId: assignment.id },
      assignmentId: assignment.id,
      courseId: assignment.courseId,
    },
  });
}

export async function notifyAssignmentDeleted(assignment: AssignmentLike) {
  const title = await courseTitle(assignment.courseId);
  await notifyUsers(await assignmentStudents(assignment), {
    type: NotificationType.ASSIGNMENT_DELETED,
    category: NotificationCategory.LEARNING,
    title: 'حُذف تكليف',
    body: `حُذف تكليف من دورة «${title}».`,
    schoolId: assignment.schoolId,
    dedupeKey: `assignment:${assignment.id}:deleted`,
    payload: {
      route: { tab: 'course', courseId: assignment.courseId },
      assignmentId: assignment.id,
      courseId: assignment.courseId,
    },
  });
}

export async function notifyAssignmentDue(
  assignment: AssignmentLike,
  type: typeof NotificationType.ASSIGNMENT_DUE_SOON | typeof NotificationType.ASSIGNMENT_OVERDUE,
) {
  const title = await courseTitle(assignment.courseId);
  await notifyUsers(await assignmentStudents(assignment), {
    type,
    category: NotificationCategory.LEARNING,
    title: type === NotificationType.ASSIGNMENT_DUE_SOON ? 'تكليف مستحق قريباً' : 'تكليف متأخر',
    body: `تكليف «${title}» ${type === NotificationType.ASSIGNMENT_DUE_SOON ? 'يستحق خلال يوم' : 'تجاوز موعد التسليم'}.`,
    schoolId: assignment.schoolId,
    dedupeKey: `assignment:${assignment.id}:${type}:${assignment.dueAt?.toISOString() ?? 'none'}`,
    payload: {
      route: { tab: 'course', courseId: assignment.courseId, assignmentId: assignment.id },
      assignmentId: assignment.id,
      courseId: assignment.courseId,
    },
  });
}

export async function notifySubmissionSubmitted(submission: SubmissionLike) {
  const student = await userName(submission.studentId);
  await notifySchoolRoles(
    submission.schoolId,
    ['SCHOOL_TEACHER', 'SCHOOL_ADMIN'],
    {
      type: NotificationType.SUBMISSION_SUBMITTED,
      category: NotificationCategory.LEARNING,
      title: 'تسليم تكليف جديد',
      body: `سلّم ${student} تكليفاً لمراجعته.`,
      dedupeKey: `submission:${submission.id}:submitted:${submission.submittedAt.toISOString()}`,
      payload: {
        route: { tab: 'course', lessonId: submission.lessonId, studentId: submission.studentId },
        submissionId: submission.id,
        lessonId: submission.lessonId,
        studentId: submission.studentId,
      },
    },
    true,
  );
}

export async function notifySubmissionGraded(submission: SubmissionLike) {
  await notifyUsers([submission.studentId], {
    type: NotificationType.SUBMISSION_GRADED,
    category: NotificationCategory.LEARNING,
    title: 'تم تقييم تكليفك',
    body: submission.points !== null ? `حصلت على ${submission.points} نقطة.` : 'تمت مراجعة تكليفك.',
    schoolId: submission.schoolId,
    dedupeKey: `submission:${submission.id}:graded:${submission.gradedAt?.toISOString() ?? 'now'}`,
    payload: {
      route: { tab: 'course', lessonId: submission.lessonId },
      submissionId: submission.id,
      lessonId: submission.lessonId,
    },
  });
}

export async function notifyAccessRequestCreated(request: AccessRequestLike) {
  const title = await courseTitle(request.courseId);
  const school = await schoolName(request.schoolId);
  const input: NotificationInput = {
    type: NotificationType.ACCESS_REQUEST_SUBMITTED,
    category: NotificationCategory.ACCESS,
    title: 'طلب وصول جديد',
    body: `طلبت ${school} الوصول إلى دورة «${title}».`,
    schoolId: request.schoolId,
    dedupeKey: `access-request:${request.id}:created`,
    payload: {
      route: { tab: 'library', accessRequestId: request.id, schoolId: request.schoolId },
      accessRequestId: request.id,
      courseId: request.courseId,
    },
  };
  await notifyPlatformOwners(input);
  await notifySchoolRoles(request.schoolId, ['SCHOOL_ADMIN'], {
    ...input,
    dedupeKey: `access-request:${request.id}:created:self`,
  });
}

export async function notifyAccessRequestResolved(request: AccessRequestLike) {
  const title = await courseTitle(request.courseId);
  const approved = request.status === 'FULFILLED';
  await notifyUsers([request.requestedById], {
    type: NotificationType.ACCESS_REQUEST_RESOLVED,
    category: NotificationCategory.ACCESS,
    title: approved ? 'تمت الموافقة على طلب الوصول' : 'تم رفض طلب الوصول',
    body: `طلب الوصول إلى دورة «${title}» ${approved ? 'مقبول' : 'مرفوض'}.`,
    schoolId: request.schoolId,
    dedupeKey: `access-request:${request.id}:resolved:${request.status}`,
    payload: {
      route: { tab: 'library', accessRequestId: request.id, courseId: request.courseId },
      accessRequestId: request.id,
      courseId: request.courseId,
    },
  });
}

export async function notifyInvoiceIssued(invoice: InvoiceLike) {
  await notifySchoolRoles(
    invoice.schoolId,
    ['SCHOOL_ADMIN'],
    {
      type: NotificationType.INVOICE_ISSUED,
      category: NotificationCategory.BILLING,
      title: 'فاتورة جديدة',
      body: `الفاتورة ${invoice.number} بقيمة ${formatSar(invoice.totalHalalas)}.`,
      dedupeKey: `invoice:${invoice.id}:issued`,
      payload: {
        route: { tab: 'billing', invoiceId: invoice.id, schoolId: invoice.schoolId },
        invoiceId: invoice.id,
      },
    },
    true,
  );
}

export async function notifyPaymentRecorded(invoice: InvoiceLike, amountHalalas: number) {
  await notifySchoolRoles(
    invoice.schoolId,
    ['SCHOOL_ADMIN'],
    {
      type: NotificationType.PAYMENT_RECORDED,
      category: NotificationCategory.BILLING,
      title: 'تم تسجيل دفعة',
      body: `سُجّل دفع بقيمة ${formatSar(amountHalalas)} على الفاتورة ${invoice.number}.`,
      payload: {
        route: { tab: 'billing', invoiceId: invoice.id, schoolId: invoice.schoolId },
        invoiceId: invoice.id,
      },
    },
    true,
  );
}

export async function notifyInvoiceDue(invoice: InvoiceLike) {
  const due = invoice.dueAt?.toISOString().slice(0, 10) ?? '';
  await notifySchoolRoles(invoice.schoolId, ['SCHOOL_ADMIN'], {
    type: NotificationType.INSTALLMENT_DUE,
    category: NotificationCategory.BILLING,
    title: 'فاتورة مستحقة قريباً',
    body: `الفاتورة ${invoice.number} بقيمة ${formatSar(invoice.totalHalalas)} مستحقة${due ? ` بتاريخ ${due}` : ''}.`,
    dedupeKey: `invoice:${invoice.id}:due:${invoice.dueAt?.toISOString() ?? 'none'}`,
    payload: {
      route: { tab: 'billing', invoiceId: invoice.id, schoolId: invoice.schoolId },
      invoiceId: invoice.id,
    },
  });
}

export async function notifyInstallmentDue(
  installment: InstallmentLike,
  invoiceNumber: string,
  overdue = false,
) {
  const dueDate = installment.dueAt?.toISOString().slice(0, 10) ?? '';
  await notifySchoolRoles(installment.schoolId, ['SCHOOL_ADMIN'], {
    type: NotificationType.INSTALLMENT_DUE,
    category: NotificationCategory.BILLING,
    title: overdue ? 'دفعة متأخرة بانتظار الاعتماد' : 'دفعة مستحقة قريباً',
    body: `دفعة بقيمة ${formatSar(installment.amountHalalas)} للفاتورة ${invoiceNumber}${dueDate ? ` مستحقة بتاريخ ${dueDate}` : ''}.`,
    dedupeKey: `installment:${installment.id}:${overdue ? 'overdue' : 'due'}:${installment.dueAt?.toISOString() ?? 'none'}`,
    payload: {
      route: { tab: 'billing', invoiceId: installment.invoiceId, schoolId: installment.schoolId },
      invoiceId: installment.invoiceId,
    },
  });
}

/** Shared by immediate emitters and the transactional notification outbox. */
export function licenseStatusNotificationInput(
  license: LicenseLike,
  status: string,
  courseTitleValue: string,
): NotificationInput & { dedupeKey: string } {
  return {
    type: NotificationType.LICENSE_STATUS_CHANGED,
    category: NotificationCategory.BILLING,
    title:
      status === 'ACTIVE'
        ? 'تم تفعيل ترخيص'
        : status === 'EXPIRED'
          ? 'انتهى ترخيص'
          : 'ترخيص قارب على الانتهاء',
    body: `ترخيص دورة «${courseTitleValue}» ${
      status === 'ACTIVE' ? 'أصبح نشطاً' : status === 'EXPIRED' ? 'منتهٍ' : 'قارب على الانتهاء'
    }.`,
    dedupeKey: `license:${license.id}:${status}:${license.expiresAt.toISOString()}`,
    payload: {
      route: { tab: 'billing', schoolId: license.schoolId, courseId: license.courseId },
      licenseId: license.id,
      courseId: license.courseId,
    },
  };
}

export async function notifyLicenseStatusChanged(license: LicenseLike, status: string) {
  await notifySchoolRoles(
    license.schoolId,
    ['SCHOOL_ADMIN'],
    licenseStatusNotificationInput(license, status, await courseTitle(license.courseId)),
  );
}

/** Shared by immediate renewal emitters and the transactional expiry outbox. */
export function contractNotificationInput(
  contract: ContractLike,
  status: 'RENEWED' | 'EXPIRED',
): NotificationInput & { dedupeKey: string } {
  return {
    type: status === 'RENEWED' ? NotificationType.CONTRACT_RENEWED : NotificationType.CONTRACT_EXPIRED,
    category: NotificationCategory.BILLING,
    title: status === 'RENEWED' ? 'تم تجديد العقد' : 'انتهى العقد',
    body:
      status === 'RENEWED'
        ? `أُنشئ تجديد للعقد ${contract.number} لفترة جديدة.`
        : `انتهت صلاحية العقد ${contract.number}.`,
    dedupeKey: `contract:${contract.id}:${status.toLowerCase()}:${contract.endDate.toISOString()}`,
    payload: {
      route: { tab: 'billing', contractId: contract.id, schoolId: contract.schoolId },
      contractId: contract.id,
    },
  };
}

export async function notifyContractRenewed(contract: ContractLike) {
  await notifySchoolRoles(
    contract.schoolId,
    ['SCHOOL_ADMIN'],
    contractNotificationInput(contract, 'RENEWED'),
    true,
  );
}

export async function notifyMemberCreated(member: MembershipLike, actorId?: string | null) {
  const recipients = [member.userId, ...(actorId && actorId !== member.userId ? [actorId] : [])];
  await notifyUsers(recipients, {
    type: NotificationType.MEMBER_CREATED,
    category: NotificationCategory.ACCOUNT,
    title: 'تم إنشاء حسابك',
    body: `أُضيف حسابك إلى ${await schoolName(member.schoolId)}.`,
    schoolId: member.schoolId,
    dedupeKey: `member:${member.id}:created`,
    payload: {
      route: { tab: 'schools', schoolId: member.schoolId, tabKey: 'staff', membershipId: member.id },
      membershipId: member.id,
    },
  });
}

export async function notifyMemberUpdated(
  member: MembershipLike,
  changedFields: string[],
  actorId?: string | null,
) {
  const recipients = [member.userId, ...(actorId && actorId !== member.userId ? [actorId] : [])];
  await notifyUsers(recipients, {
    type: NotificationType.MEMBER_UPDATED,
    category: NotificationCategory.ACCOUNT,
    title: 'تم تحديث بيانات الحساب',
    body: `تم تعديل ${changedFields.join(' و') || 'بيانات الحساب'}.`,
    schoolId: member.schoolId,
    payload: {
      route: { tab: 'schools', schoolId: member.schoolId, tabKey: 'staff', membershipId: member.id },
      membershipId: member.id,
      changedFields,
    },
  });
}

export async function notifyStudentsImported(
  schoolId: string,
  count: number,
  actorId?: string | null,
) {
  await notifySchoolRoles(
    schoolId,
    ['SCHOOL_ADMIN'],
    {
      type: NotificationType.MEMBER_CREATED,
      category: NotificationCategory.ACCOUNT,
      title: 'تم استيراد طلاب',
      body: `أُضيف ${count} طالباً إلى المدرسة.`,
      dedupeKey: `students-import:${schoolId}:${actorId ?? 'system'}:${Date.now()}`,
      payload: {
        route: { tab: 'schools', schoolId, tabKey: 'students' },
        count,
      },
    },
    true,
  );
}

export async function notifyStudentCodeRegenerated(membershipId: string, actorId?: string | null) {
  const membership = await withSystem((tx) =>
    tx.schoolMembership.findUnique({ where: { id: membershipId } }),
  );
  if (!membership) return;
  const recipients = await withSystem(async (tx) => {
    const admins = await tx.schoolMembership.findMany({
      where: { schoolId: membership.schoolId, role: 'SCHOOL_ADMIN', status: 'ACTIVE' },
      select: { userId: true },
    });
    return admins.map((row) => row.userId).filter((id) => id !== actorId);
  });
  await notifyUsers(recipients, {
    type: NotificationType.STUDENT_CODE_REGENERATED,
    category: NotificationCategory.ACCOUNT,
    title: 'تم إعادة توليد رمز طالب',
    body: 'أُعيد توليد رمز دخول أحد الطلاب. راجع ملف المدرسة للاطلاع عليه.',
    schoolId: membership.schoolId,
    payload: {
      route: { tab: 'schools', schoolId: membership.schoolId, tabKey: 'students', membershipId },
      membershipId,
    },
  });
}

export async function notifySecurityChanged(userId: string, action: string) {
  await notifyUsers([userId], {
    type: NotificationType.SECURITY_CHANGED,
    category: NotificationCategory.ACCOUNT,
    title: 'تحديث أمني للحساب',
    body: action,
    payload: { route: { key: 'profile' } },
  });
}

export async function notifySchoolUpdated(
  schoolId: string,
  changedFields: string[],
  actorId?: string | null,
) {
  const recipients = await withSystem(async (tx) => {
    const members = await tx.schoolMembership.findMany({
      where: { schoolId, status: 'ACTIVE' },
      select: { userId: true },
    });
    return members.map((row) => row.userId).filter((id) => id !== actorId);
  });
  const name = await schoolName(schoolId);
  await notifyUsers(recipients, {
    type: NotificationType.SCHOOL_UPDATED,
    category: NotificationCategory.SCHOOL,
    title: 'تم تحديث بيانات المدرسة',
    body: `تم تعديل ${changedFields.join(' و') || 'بيانات'} مدرسة ${name}.`,
    schoolId,
    payload: {
      route: { tab: 'schools', schoolId, tabKey: 'overview' },
      changedFields,
    },
  });
}
