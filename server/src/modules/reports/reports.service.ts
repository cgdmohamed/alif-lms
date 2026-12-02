import {
  ActivityResultStatus,
  ContractStatus,
  CourseRunStatus,
  GlobalRole,
  InvoiceStatus,
  LessonKind,
  LicenseStatus,
  MembershipRole,
  PaymentApprovalStatus,
  Prisma,
} from '@prisma/client';
import { withSystem, type Tx } from '../../db.js';
import { listEffectiveStudentIds } from '../billing/license-access.service.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import { toCsv } from '../../utils/csv.js';
import { badRequest, forbidden } from '../../utils/http-error.js';
import {
  MAX_PAGE_SIZE,
  pageSkipTake,
  paginate,
  type Paginated,
} from '../../utils/pagination.js';
import { hasPlatformPermission } from '../../utils/permissions.js';
import { effectiveGlobalRoles } from '../../utils/roles.js';
import type { ReportKind, ReportQuery } from './reports.schemas.js';
import { summarizeReport, type ReportSummary } from './reports.summary.js';

export type ReportValue = string | number | boolean | null;
export type ReportRow = Record<string, ReportValue>;
export type ReportColumn = { key: string; label: string; numeric?: boolean };
export type ReportResult = Paginated<ReportRow> & {
  kind: ReportKind;
  columns: ReportColumn[];
};

type RowResult = { rows: ReportRow[]; total: number };
type FrozenPair = {
  courseRunId: string;
  studentId: string;
  sourceClassGroupId: string | null;
};

const column = (key: string, label: string, numeric = false): ReportColumn =>
  numeric ? { key, label, numeric: true } : { key, label };

/** Column order is the CSV order too; no row may contain fields outside this list. */
const COLUMNS: Record<ReportKind, ReportColumn[]> = {
  students: [
    column('studentName', 'الطالب'),
    column('schoolName', 'المدرسة'),
    column('className', 'الصف'),
    column('courseTitle', 'الدورة'),
    column('runName', 'المجموعة التدريبية'),
    column('membershipStatus', 'حالة العضوية'),
    column('progressPct', 'نسبة الإنجاز', true),
    column('completedLessons', 'دروس مكتملة', true),
    column('totalLessons', 'إجمالي الدروس', true),
    column('gradedAttempts', 'محاولات مقيّمة', true),
    column('averageScorePct', 'متوسط الدرجة', true),
    column('attendedSessions', 'جلسات بحضور', true),
    column('updatedAt', 'آخر تحديث'),
  ],
  schools: [
    column('schoolName', 'المدرسة'),
    column('schoolStatus', 'الحالة'),
    column('activeStudents', 'طلاب نشطون', true),
    column('teachers', 'معلمون', true),
    column('classes', 'صفوف', true),
    column('runs', 'مجموعات تدريبية', true),
    column('sessions', 'لقاءات', true),
    column('invoices', 'فواتير', true),
    column('totalSar', 'إجمالي الفواتير (ر.س)', true),
    column('paidSar', 'المدفوع (ر.س)', true),
    column('outstandingSar', 'المتبقي (ر.س)', true),
    column('activeLicenses', 'تراخيص فعّالة', true),
    column('expiringLicenses', 'تراخيص قاربت على الانتهاء', true),
    column('activeContracts', 'عقود فعّالة', true),
  ],
  classes: [
    column('className', 'الصف'),
    column('schoolName', 'المدرسة'),
    column('grade', 'المرحلة'),
    column('members', 'الأعضاء', true),
    column('activeStudents', 'طلاب نشطون', true),
    column('promotedStudents', 'طلاب تم ترقيتهم', true),
    column('previousGrade', 'المرحلة السابقة'),
    column('academicPeriod', 'الفصل الدراسي'),
    column('promotedAt', 'تاريخ الترقية'),
    column('assignments', 'تكليفات', true),
    column('runLearners', 'متعلّمون في مجموعات', true),
    column('gradedAttempts', 'محاولات مقيّمة', true),
    column('averageScorePct', 'متوسط الدرجة', true),
    column('attendedSessions', 'جلسات بحضور', true),
  ],
  courses: [
    column('courseTitle', 'الدورة'),
    column('courseStatus', 'حالة الدورة'),
    column('runs', 'مجموعات تدريبية', true),
    column('learners', 'متعلّمون مسجلون', true),
    column('completions', 'سجلات إنجاز', true),
    column('averageProgressPct', 'متوسط الإنجاز', true),
    column('gradedAttempts', 'محاولات مقيّمة', true),
    column('averageScorePct', 'متوسط الدرجة', true),
    column('sessions', 'لقاءات', true),
    column('activeLicenses', 'تراخيص فعّالة', true),
  ],
  instructors: [
    column('instructorName', 'المحاضر'),
    column('schoolName', 'المدرسة'),
    column('sessions', 'لقاءات', true),
    column('endedSessions', 'لقاءات منتهية', true),
    column('attendedLearners', 'متعلّمون حضروا', true),
    column('runs', 'مجموعات تدريبية', true),
    column('runLearners', 'متعلّمون في مجموعات', true),
    column('gradedAttempts', 'محاولات مقيّمة', true),
    column('averageScorePct', 'متوسط الدرجة', true),
  ],
  sessions: [
    column('scheduledAt', 'الموعد'),
    column('schoolName', 'المدرسة'),
    column('courseTitle', 'الدورة'),
    column('runName', 'المجموعة التدريبية'),
    column('instructorName', 'المحاضر'),
    column('status', 'الحالة'),
    column('durationMinutes', 'المدة بالدقائق', true),
    column('attendance', 'الحضور', true),
    column('learners', 'متعلّمون', true),
    column('activityLaunches', 'أنشطة مُطلقة', true),
    column('gradedAttempts', 'محاولات مقيّمة', true),
    column('averageScorePct', 'متوسط الدرجة', true),
    column('hasRecording', 'يوجد تسجيل'),
  ],
  activities: [
    column('activityKind', 'نوع النشاط'),
    column('activityTitle', 'العنوان المحفوظ'),
    column('questionCount', 'عدد الأسئلة', true),
    column('mode', 'نمط التنفيذ'),
    column('attempts', 'المحاولات', true),
    column('graded', 'مقيّمة', true),
    column('pending', 'قيد الانتظار', true),
    column('averageScorePct', 'متوسط الدرجة', true),
    column('lastAttemptAt', 'آخر محاولة'),
  ],
  groups: [
    column('runName', 'المجموعة التدريبية'),
    column('schoolName', 'المدرسة'),
    column('courseTitle', 'الدورة'),
    column('period', 'الفترة'),
    column('status', 'الحالة'),
    column('leadInstructorName', 'المحاضر الرئيسي'),
    column('members', 'الأعضاء', true),
    column('classDerived', 'من صفوف', true),
    column('direct', 'إضافة مباشرة', true),
    column('averageProgressPct', 'متوسط الإنجاز', true),
    column('gradedAttempts', 'محاولات مقيّمة', true),
    column('averageScorePct', 'متوسط الدرجة', true),
    column('sessions', 'لقاءات', true),
    column('attendance', 'حضور', true),
  ],
  financial: [
    column('schoolName', 'المدرسة'),
    column('invoiceNumber', 'رقم الفاتورة'),
    column('status', 'الحالة'),
    column('issuedAt', 'تاريخ الإصدار'),
    column('dueAt', 'تاريخ الاستحقاق'),
    column('subtotalSar', 'المجموع قبل الضريبة (ر.س)', true),
    column('discountSar', 'الخصم (ر.س)', true),
    column('vatSar', 'الضريبة (ر.س)', true),
    column('totalSar', 'الإجمالي (ر.س)', true),
    column('paidSar', 'المدفوع (ر.س)', true),
    column('balanceSar', 'المتبقي (ر.س)', true),
    column('installments', 'دفعات', true),
    column('approvedInstallments', 'دفعات معتمدة', true),
  ],
  licensing: [
    column('schoolName', 'المدرسة'),
    column('courseTitle', 'الدورة'),
    column('status', 'حالة الترخيص'),
    column('seats', 'المقاعد', true),
    column('assignedSeats', 'المقاعد المسندة', true),
    column('activatedAt', 'تاريخ التفعيل'),
    column('expiresAt', 'تاريخ الانتهاء'),
    column('contractNumber', 'رقم العقد'),
    column('contractStatus', 'حالة العقد'),
    column('renewalCount', 'عدد التجديدات', true),
  ],
};

const SENSITIVE_KINDS = new Set<ReportKind>(['schools', 'financial', 'licensing']);

const date = (value: Date | null | undefined): string =>
  value ? value.toISOString().slice(0, 10) : '';
const dateTime = (value: Date | null | undefined): string => value?.toISOString() ?? '';
const money = (halalas: number): number => Math.round(halalas) / 100;
const numeric = (value: number | null | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;

function membershipStatusLabel(status: string): string {
  if (status === 'ACTIVE') return 'نشط';
  if (status === 'SUSPENDED') return 'موقوف';
  return 'منتهٍ';
}

const invoiceStatusLabel: Record<InvoiceStatus, string> = {
  [InvoiceStatus.DRAFT]: 'مسودة',
  [InvoiceStatus.AWAITING_TRANSFER]: 'بانتظار التحويل',
  [InvoiceStatus.PARTIAL]: 'مدفوعة جزئياً',
  [InvoiceStatus.PAID]: 'مدفوعة',
  [InvoiceStatus.VOID]: 'ملغية',
};

const licenseStatusLabel: Record<LicenseStatus, string> = {
  [LicenseStatus.PENDING]: 'بانتظار التفعيل',
  [LicenseStatus.ACTIVE]: 'فعّال',
  [LicenseStatus.EXPIRED]: 'منتهٍ',
};

const contractStatusLabel: Record<ContractStatus, string> = {
  [ContractStatus.DRAFT]: 'مسودة',
  [ContractStatus.APPROVED]: 'معتمد',
  [ContractStatus.ACTIVE]: 'فعّال',
  [ContractStatus.EXPIRED]: 'منتهٍ',
  [ContractStatus.TERMINATED]: 'مُنهٍِ',
};

const runStatusLabel: Record<CourseRunStatus, string> = {
  [CourseRunStatus.DRAFT]: 'مسودة',
  [CourseRunStatus.ACTIVE]: 'نشطة',
  [CourseRunStatus.COMPLETED]: 'مكتملة',
  [CourseRunStatus.CANCELLED]: 'ملغية',
};

/**
 * Static roles only: owner sees every tenant, school staff are pinned to their
 * school, and platform staff with a management permission must name the tenant.
 */
export function resolveReportScope(
  auth: AuthContext,
  query: ReportQuery,
  kind: ReportKind,
): string | null {
  const roles = effectiveGlobalRoles(auth);
  if (roles.includes(GlobalRole.PLATFORM_OWNER)) return query.schoolId ?? null;

  if (hasPlatformPermission(auth, 'SCHOOL_MANAGE') || hasPlatformPermission(auth, 'FINANCE_MANAGE')) {
    if (!query.schoolId) throw badRequest('حدد المدرسة لعرض التقرير');
    return query.schoolId;
  }

  if (auth.schoolId) {
    if (query.schoolId && query.schoolId !== auth.schoolId) {
      throw forbidden('لا توجد صلاحية على هذه المدرسة');
    }
    if (auth.schoolRole === MembershipRole.SCHOOL_ADMIN) return auth.schoolId;
    if (
      auth.schoolRole === MembershipRole.SCHOOL_TEACHER &&
      !SENSITIVE_KINDS.has(kind)
    ) {
      return auth.schoolId;
    }
  }
  throw forbidden('هذا التقرير غير مسموح لدورك');
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function asDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  // Date-only inputs keep the UTC-midnight semantics of the previous coercion.
  if (DATE_ONLY.test(value)) {
    const at = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isNaN(at.valueOf())) return at;
  }
  return new Date(value);
}

/**
 * A date-only `to` covers the whole selected day, so it becomes an exclusive
 * next-day boundary. Explicit timestamps stay inclusive at the exact instant.
 */
function dateFilter(query: ReportQuery): Prisma.DateTimeFilter {
  const filter: Prisma.DateTimeFilter = {};
  if (query.from) filter.gte = asDate(query.from);
  if (query.to) {
    const end = asDate(query.to);
    if (typeof query.to === 'string' && DATE_ONLY.test(query.to)) {
      filter.lt = new Date(end.valueOf() + 86_400_000);
    } else {
      filter.lte = end;
    }
  }
  return filter;
}

function dateRange(
  query: ReportQuery,
  field: 'createdAt' | 'updatedAt' | 'scheduledAt' | 'completedAt' | 'expiresAt' | 'startedAt',
): Record<string, Prisma.DateTimeFilter> {
  const filter = dateFilter(query);
  return Object.keys(filter).length > 0 ? { [field]: filter } : {};
}

async function nameMap(
  tx: Tx,
  model: 'school' | 'course' | 'courseRun' | 'user',
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const select = model === 'courseRun' ? { id: true, name: true } : { id: true, name: true };
  if (model === 'course') {
    const rows = await tx.course.findMany({
      where: { id: { in: unique } },
      select: { id: true, title: true },
    });
    return new Map(rows.map((row) => [row.id, row.title]));
  }
  const rows = await (model === 'school'
    ? tx.school.findMany({ where: { id: { in: unique } }, select })
    : model === 'courseRun'
      ? tx.courseRun.findMany({ where: { id: { in: unique } }, select })
      : tx.user.findMany({ where: { id: { in: unique } }, select }));
  return new Map(rows.map((row) => [row.id, row.name]));
}

async function frozenPairs(
  tx: Tx,
  args: {
    schoolId?: string | null;
    classGroupId?: string;
    classIds?: string[];
    courseRunId?: string;
    courseId?: string;
    studentId?: string;
  },
): Promise<FrozenPair[]> {
  const where: Prisma.CourseRunMemberWhereInput = {
    ...(args.schoolId ? { schoolId: args.schoolId } : {}),
    ...(args.classGroupId ? { sourceClassGroupId: args.classGroupId } : {}),
    ...(args.classIds ? { sourceClassGroupId: { in: args.classIds } } : {}),
    ...(args.courseRunId ? { courseRunId: args.courseRunId } : {}),
    ...(args.studentId ? { studentId: args.studentId } : {}),
    ...(args.courseId ? { courseRun: { courseId: args.courseId } } : {}),
  };
  return tx.courseRunMember.findMany({
    where,
    select: { courseRunId: true, studentId: true, sourceClassGroupId: true },
  });
}

function pairKey(courseRunId: string, studentId: string): string {
  return `${courseRunId}|${studentId}`;
}

async function attemptWhere(
  tx: Tx,
  schoolId: string | null,
  query: ReportQuery,
  pairs?: FrozenPair[],
): Promise<Prisma.AttemptRunWhereInput> {
  const conditions: Prisma.AttemptRunWhereInput[] = [];
  if (schoolId) conditions.push({ schoolId });
  if (query.courseRunId) conditions.push({ courseRunId: query.courseRunId });
  if (query.courseId) conditions.push({ courseId: query.courseId });
  if (query.studentId) conditions.push({ studentId: query.studentId });
  if (query.instructorId) {
    conditions.push({
      OR: [
        { courseRun: { leadInstructorId: query.instructorId } },
        { courseRun: { instructors: { some: { userId: query.instructorId } } } },
        { liveSession: { instructorId: query.instructorId } },
      ],
    });
  }
  if (query.classGroupId || pairs) {
    const matching = pairs ?? (await frozenPairs(tx, { schoolId, ...query }));
    conditions.push(
      matching.length > 0
        ? {
            OR: matching.map((pair) => ({
              courseRunId: pair.courseRunId,
              studentId: pair.studentId,
            })),
          }
        : { id: { in: [] } },
    );
  }
  const completedRange = dateFilter(query);
  if (Object.keys(completedRange).length > 0) {
    conditions.push({ completedAt: completedRange });
  }
  return { AND: conditions };
}

function snapshotMeta(value: Prisma.JsonValue): { title: string | null; kind: string | null; questionCount: number } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { title: null, kind: null, questionCount: 0 };
  }
  const object = value as Record<string, unknown>;
  return {
    title: typeof object.title === 'string' ? object.title : null,
    kind: typeof object.kind === 'string' ? object.kind : null,
    questionCount: Array.isArray(object.questions) ? object.questions.length : 0,
  };
}

async function studentsReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const where: Prisma.ProgressWhereInput = {
    ...(schoolId ? { schoolId } : {}),
    ...(query.courseRunId ? { courseRunId: query.courseRunId } : {}),
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...(query.studentId ? { studentId: query.studentId } : {}),
    ...dateRange(query, 'updatedAt'),
  };
  const extra: Prisma.ProgressWhereInput[] = [];
  if (query.classGroupId) {
    extra.push({
      student: {
        memberships: {
          some: { classGroupId: query.classGroupId, ...(schoolId ? { schoolId } : {}) },
        },
      },
    });
  }
  if (query.instructorId) {
    extra.push({
      OR: [
        { courseRun: { leadInstructorId: query.instructorId } },
        { courseRun: { instructors: { some: { userId: query.instructorId } } } },
      ],
    });
  }
  if (extra.length > 0) where.AND = extra;

  const [progressRows, total] = await Promise.all([
    tx.progress.findMany({ where, ...pageSkipTake(query), orderBy: [{ updatedAt: 'desc' }] }),
    tx.progress.count({ where }),
  ]);
  const studentIds = progressRows.map((row) => row.studentId);
  const courseIds = progressRows.map((row) => row.courseId);
  const runIds = progressRows.map((row) => row.courseRunId).filter((id): id is string => Boolean(id));

  const [memberships, schools, courses, runs] = await Promise.all([
    tx.schoolMembership.findMany({
      where: {
        ...(schoolId ? { schoolId } : {}),
        userId: { in: studentIds },
        role: MembershipRole.STUDENT,
      },
      select: {
        userId: true,
        status: true,
        classGroup: { select: { name: true } },
        user: { select: { name: true } },
      },
    }),
    nameMap(tx, 'school', progressRows.map((row) => row.schoolId)),
    nameMap(tx, 'course', courseIds),
    nameMap(tx, 'courseRun', runIds),
  ]);
  const memberByStudent = new Map(memberships.map((row) => [row.userId, row]));

  const attempts = await tx.attemptRun.groupBy({
    by: ['schoolId', 'studentId', 'courseId', 'courseRunId'],
    where: {
      AND: [
        await attemptWhere(tx, schoolId, { ...query, classGroupId: undefined }),
        { studentId: { in: studentIds } },
        { courseId: { in: courseIds } },
        { resultStatus: ActivityResultStatus.GRADED },
      ],
    },
    _count: { _all: true },
    _avg: { scorePercent: true },
  });
  const attemptByKey = new Map(
    attempts.map((row) => [
      `${row.schoolId}|${row.studentId}|${row.courseId}|${row.courseRunId ?? ''}`,
      { count: row._count._all, average: numeric(row._avg.scorePercent) },
    ]),
  );

  const attendance = await tx.liveAttendance.findMany({
    where: {
      ...(schoolId ? { schoolId } : {}),
      userId: { in: studentIds },
      role: 'LEARNER',
      ...(query.courseRunId ? { courseRunId: query.courseRunId } : {}),
      session: {
        ...(query.courseId ? { courseId: query.courseId } : {}),
        ...(query.instructorId ? { instructorId: query.instructorId } : {}),
      },
    },
    select: { userId: true, sessionId: true, session: { select: { courseId: true } } },
  });
  const attended = new Map<string, Set<string>>();
  for (const row of attendance) {
    const key = `${row.userId}|${row.session.courseId}`;
    const set = attended.get(key) ?? new Set<string>();
    set.add(row.sessionId);
    attended.set(key, set);
  }

  const rows: ReportRow[] = progressRows.map((row) => {
    const member = memberByStudent.get(row.studentId);
    const attemptKey = `${row.schoolId}|${row.studentId}|${row.courseId}|${row.courseRunId ?? ''}`;
    return {
      studentName: member?.user.name ?? 'طالب',
      schoolName: schools.get(row.schoolId) ?? '',
      className: member?.classGroup?.name ?? '',
      courseTitle: courses.get(row.courseId) ?? '',
      runName: row.courseRunId ? (runs.get(row.courseRunId) ?? '') : '',
      membershipStatus: membershipStatusLabel(member?.status ?? 'ACTIVE'),
      progressPct: row.pct,
      completedLessons: row.completedLessons,
      totalLessons: row.totalLessons,
      gradedAttempts: attemptByKey.get(attemptKey)?.count ?? 0,
      averageScorePct: attemptByKey.get(attemptKey)?.average ?? 0,
      attendedSessions: attended.get(`${row.studentId}|${row.courseId}`)?.size ?? 0,
      updatedAt: date(row.updatedAt),
    };
  });
  return { rows, total };
}

async function schoolsReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const [schools, total] = await Promise.all([
    tx.school.findMany({
      where: { ...(schoolId ? { id: schoolId } : {}), ...dateRange(query, 'createdAt') },
      ...pageSkipTake(query),
      orderBy: { name: 'asc' },
    }),
    tx.school.count({
      where: { ...(schoolId ? { id: schoolId } : {}), ...dateRange(query, 'createdAt') },
    }),
  ]);
  const ids = schools.map((school) => school.id);

  const [members, classes, runs, sessions, invoices, licenses, activeExpiring, contracts] =
    await Promise.all([
      tx.schoolMembership.groupBy({
        by: ['schoolId', 'role', 'status'],
        where: { schoolId: { in: ids } },
        _count: { _all: true },
      }),
      tx.classGroup.groupBy({
        by: ['schoolId'],
        where: { schoolId: { in: ids } },
        _count: { _all: true },
      }),
      tx.courseRun.groupBy({
        by: ['schoolId'],
        where: { schoolId: { in: ids } },
        _count: { _all: true },
      }),
      tx.liveSession.groupBy({
        by: ['schoolId'],
        where: { schoolId: { in: ids } },
        _count: { _all: true },
      }),
      tx.invoice.groupBy({
        by: ['schoolId'],
        where: {
          schoolId: { in: ids },
          status: { not: InvoiceStatus.VOID },
          ...dateRange(query, 'createdAt'),
        },
        _count: { _all: true },
        _sum: {
          totalHalalas: true,
          paidAmountHalalas: true,
          discountHalalas: true,
        },
      }),
      tx.license.groupBy({
        by: ['schoolId', 'status'],
        where: { schoolId: { in: ids }, ...dateRange(query, 'expiresAt') },
        _count: { _all: true },
      }),
      tx.license.groupBy({
        by: ['schoolId'],
        where: {
          schoolId: { in: ids },
          status: LicenseStatus.ACTIVE,
          expiresAt: { gte: new Date(), lte: new Date(Date.now() + 30 * 86_400_000) },
        },
        _count: { _all: true },
      }),
      tx.contract.groupBy({
        by: ['schoolId', 'status'],
        where: { schoolId: { in: ids } },
        _count: { _all: true },
      }),
    ]);

  const rows: ReportRow[] = schools.map((school) => {
    const studentCount = members
      .filter(
        (row) =>
          row.schoolId === school.id &&
          row.role === MembershipRole.STUDENT &&
          row.status === 'ACTIVE',
      )
      .reduce((sum, row) => sum + row._count._all, 0);
    const teacherCount = members
      .filter((row) => row.schoolId === school.id && row.role === MembershipRole.SCHOOL_TEACHER)
      .reduce((sum, row) => sum + row._count._all, 0);
    const invoice = invoices.find((row) => row.schoolId === school.id);
    const totalHalalas = invoice?._sum.totalHalalas ?? 0;
    const paidHalalas = invoice?._sum.paidAmountHalalas ?? 0;
    return {
      schoolName: school.name,
      schoolStatus: school.status === 'ACTIVE' ? 'نشطة' : school.status === 'SUSPENDED' ? 'موقوفة' : 'مغلقة',
      activeStudents: studentCount,
      teachers: teacherCount,
      classes: classes.find((row) => row.schoolId === school.id)?._count._all ?? 0,
      runs: runs.find((row) => row.schoolId === school.id)?._count._all ?? 0,
      sessions: sessions.find((row) => row.schoolId === school.id)?._count._all ?? 0,
      invoices: invoice?._count._all ?? 0,
      totalSar: money(totalHalalas),
      paidSar: money(paidHalalas),
      outstandingSar: money(Math.max(0, totalHalalas - paidHalalas)),
      activeLicenses: licenses
        .filter((row) => row.schoolId === school.id && row.status === LicenseStatus.ACTIVE)
        .reduce((sum, row) => sum + row._count._all, 0),
      expiringLicenses: activeExpiring.find((row) => row.schoolId === school.id)?._count._all ?? 0,
      activeContracts: contracts
        .filter((row) => row.schoolId === school.id && row.status === ContractStatus.ACTIVE)
        .reduce((sum, row) => sum + row._count._all, 0),
    };
  });
  return { rows, total };
}

async function classesReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const [classes, total] = await Promise.all([
    tx.classGroup.findMany({
      where: {
        ...(schoolId ? { schoolId } : {}),
        ...(query.classGroupId ? { id: query.classGroupId } : {}),
        ...dateRange(query, 'createdAt'),
      },
      ...pageSkipTake(query),
      orderBy: { name: 'asc' },
    }),
    tx.classGroup.count({
      where: {
        ...(schoolId ? { schoolId } : {}),
        ...(query.classGroupId ? { id: query.classGroupId } : {}),
        ...dateRange(query, 'createdAt'),
      },
    }),
  ]);
  const ids = classes.map((row) => row.id);
  const schools = await nameMap(tx, 'school', classes.map((row) => row.schoolId));

  const [members, promoted, assignments, pairs] = await Promise.all([
    tx.schoolMembership.groupBy({
      by: ['classGroupId', 'status'],
      where: { classGroupId: { in: ids } },
      _count: { _all: true },
    }),
    tx.schoolMembership.groupBy({
      by: ['classGroupId'],
      where: { classGroupId: { in: ids }, promotedAt: { not: null } },
      _count: { _all: true },
    }),
    tx.assignment.groupBy({
      by: ['classGroupId'],
      where: { classGroupId: { in: ids } },
      _count: { _all: true },
    }),
    frozenPairs(tx, {
      schoolId,
      classIds: ids,
      courseRunId: query.courseRunId,
      courseId: query.courseId,
      studentId: query.studentId,
    }),
  ]);

  const sourceByPair = new Map(pairs.map((pair) => [pairKey(pair.courseRunId, pair.studentId), pair]));
  const runIds = [...new Set(pairs.map((pair) => pair.courseRunId))];
  const studentIds = [...new Set(pairs.map((pair) => pair.studentId))];
  let attempts: Array<{ courseRunId: string | null; studentId: string; scorePercent: number | null; resultStatus: ActivityResultStatus }> = [];
  let attendance: Array<{ courseRunId: string | null; userId: string; sessionId: string }> = [];
  if (runIds.length > 0 && studentIds.length > 0) {
    [attempts, attendance] = await Promise.all([
      tx.attemptRun.findMany({
        where: {
          AND: [
            await attemptWhere(tx, schoolId, { ...query, classGroupId: undefined }, pairs),
            { courseRunId: { in: runIds } },
            { studentId: { in: studentIds } },
          ],
        },
        select: {
          courseRunId: true,
          studentId: true,
          scorePercent: true,
          resultStatus: true,
        },
      }),
      tx.liveAttendance.findMany({
        where: {
          ...(schoolId ? { schoolId } : {}),
          courseRunId: { in: runIds },
          userId: { in: studentIds },
          role: 'LEARNER',
        },
        select: { courseRunId: true, userId: true, sessionId: true },
      }),
    ]);
  }

  const attemptStats = new Map<string, { count: number; sum: number; graded: number }>();
  for (const row of attempts) {
    if (!row.courseRunId) continue;
    const pair = sourceByPair.get(pairKey(row.courseRunId, row.studentId));
    if (!pair?.sourceClassGroupId) continue;
    const stats = attemptStats.get(pair.sourceClassGroupId) ?? { count: 0, sum: 0, graded: 0 };
    stats.count += 1;
    if (row.resultStatus === ActivityResultStatus.GRADED && row.scorePercent !== null) {
      stats.sum += row.scorePercent;
      stats.graded += 1;
    }
    attemptStats.set(pair.sourceClassGroupId, stats);
  }
  const attendanceSets = new Map<string, Set<string>>();
  for (const row of attendance) {
    const pair = row.courseRunId
      ? sourceByPair.get(pairKey(row.courseRunId, row.userId))
      : undefined;
    if (!pair?.sourceClassGroupId) continue;
    const set = attendanceSets.get(pair.sourceClassGroupId) ?? new Set<string>();
    set.add(row.sessionId);
    attendanceSets.set(pair.sourceClassGroupId, set);
  }
  const learnersByClass = new Map<string, Set<string>>();
  for (const pair of pairs) {
    if (!pair.sourceClassGroupId) continue;
    const set = learnersByClass.get(pair.sourceClassGroupId) ?? new Set<string>();
    set.add(pair.studentId);
    learnersByClass.set(pair.sourceClassGroupId, set);
  }

  const rows: ReportRow[] = classes.map((row) => {
    const stats = attemptStats.get(row.id);
    return {
      className: row.name,
      schoolName: schools.get(row.schoolId) ?? '',
      grade: row.grade ?? '',
      members: members
        .filter((member) => member.classGroupId === row.id)
        .reduce((sum, member) => sum + member._count._all, 0),
      activeStudents: members
        .filter(
          (member) => member.classGroupId === row.id && member.status === 'ACTIVE',
        )
        .reduce((sum, member) => sum + member._count._all, 0),
      promotedStudents: promoted.find((item) => item.classGroupId === row.id)?._count._all ?? 0,
      previousGrade: row.previousGrade ?? '',
      academicPeriod: row.academicPeriod ?? '',
      promotedAt: date(row.promotedAt),
      assignments: assignments.find((item) => item.classGroupId === row.id)?._count._all ?? 0,
      runLearners: learnersByClass.get(row.id)?.size ?? 0,
      gradedAttempts: stats?.graded ?? 0,
      averageScorePct: stats?.graded ? numeric(stats.sum / stats.graded) : 0,
      attendedSessions: attendanceSets.get(row.id)?.size ?? 0,
    };
  });
  return { rows, total };
}

async function coursesReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const [courses, total] = await Promise.all([
    tx.course.findMany({
      where: { ...(query.courseId ? { id: query.courseId } : {}), ...dateRange(query, 'createdAt') },
      ...pageSkipTake(query),
      orderBy: { title: 'asc' },
    }),
    tx.course.count({
      where: { ...(query.courseId ? { id: query.courseId } : {}), ...dateRange(query, 'createdAt') },
    }),
  ]);
  const ids = courses.map((course) => course.id);
  const [runs, members, progress, attempts, sessions, licenses] = await Promise.all([
    tx.courseRun.groupBy({
      by: ['courseId'],
      where: { courseId: { in: ids }, ...(schoolId ? { schoolId } : {}) },
      _count: { _all: true },
    }),
    tx.courseRunMember.findMany({
      where: {
        ...(schoolId ? { schoolId } : {}),
        courseRun: { courseId: { in: ids } },
        ...(query.classGroupId ? { sourceClassGroupId: query.classGroupId } : {}),
      },
      select: { studentId: true, courseRun: { select: { courseId: true } } },
    }),
    tx.progress.groupBy({
      by: ['courseId'],
      where: { courseId: { in: ids }, ...(schoolId ? { schoolId } : {}) },
      _count: { _all: true },
      _avg: { pct: true },
    }),
    tx.attemptRun.groupBy({
      by: ['courseId'],
      where: {
        AND: [
          await attemptWhere(tx, schoolId, { ...query, courseId: undefined }),
          { courseId: { in: ids } },
          { resultStatus: ActivityResultStatus.GRADED },
        ],
      },
      _count: { _all: true },
      _avg: { scorePercent: true },
    }),
    tx.liveSession.groupBy({
      by: ['courseId'],
      where: { courseId: { in: ids }, ...(schoolId ? { schoolId } : {}) },
      _count: { _all: true },
    }),
    tx.license.groupBy({
      by: ['courseId'],
      where: { courseId: { in: ids }, status: LicenseStatus.ACTIVE, ...(schoolId ? { schoolId } : {}) },
      _count: { _all: true },
    }),
  ]);
  const learners = new Map<string, Set<string>>();
  for (const member of members) {
    const set = learners.get(member.courseRun.courseId) ?? new Set<string>();
    set.add(member.studentId);
    learners.set(member.courseRun.courseId, set);
  }

  const rows: ReportRow[] = courses.map((course) => ({
    courseTitle: course.title,
    courseStatus: course.status === 'PUBLISHED' ? 'منشورة' : course.status === 'DRAFT' ? 'مسودة' : 'مؤرشفة',
    runs: runs.find((row) => row.courseId === course.id)?._count._all ?? 0,
    learners: learners.get(course.id)?.size ?? 0,
    completions: progress.find((row) => row.courseId === course.id)?._count._all ?? 0,
    averageProgressPct: numeric(progress.find((row) => row.courseId === course.id)?._avg.pct),
    gradedAttempts: attempts.find((row) => row.courseId === course.id)?._count._all ?? 0,
    averageScorePct: numeric(attempts.find((row) => row.courseId === course.id)?._avg.scorePercent),
    sessions: sessions.find((row) => row.courseId === course.id)?._count._all ?? 0,
    activeLicenses: licenses.find((row) => row.courseId === course.id)?._count._all ?? 0,
  }));
  return { rows, total };
}

type InstructorStats = {
  sessions: number;
  ended: number;
  attended: Set<string>;
  runs: Set<string>;
  runLearners: Set<string>;
  attempts: number;
  scoreSum: number;
  graded: number;
  schools: Set<string>;
};

async function instructorsReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const tenant = schoolId ? { schoolId } : {};
  const where: Prisma.UserWhereInput = {
    ...(query.instructorId ? { id: query.instructorId } : {}),
    OR: [
      { taughtLiveSessions: { some: { ...tenant, ...dateRange(query, 'scheduledAt') } } },
      { ledCourseRuns: { some: { ...tenant, ...(query.courseId ? { courseId: query.courseId } : {}) } } },
      {
        additionalCourseRuns: {
          some: { ...tenant, ...(query.courseId ? { courseRun: { courseId: query.courseId } } : {}) },
        },
      },
    ],
  };
  const [users, total] = await Promise.all([
    tx.user.findMany({ where, ...pageSkipTake(query), orderBy: { name: 'asc' } }),
    tx.user.count({ where }),
  ]);
  const ids = users.map((user) => user.id);
  const stats = new Map<string, InstructorStats>();
  const get = (id: string) => {
    const value = stats.get(id) ?? {
      sessions: 0,
      ended: 0,
      attended: new Set<string>(),
      runs: new Set<string>(),
      runLearners: new Set<string>(),
      attempts: 0,
      scoreSum: 0,
      graded: 0,
      schools: new Set<string>(),
    };
    stats.set(id, value);
    return value;
  };

  const [sessions, sessionStatuses, attendance, runs] = await Promise.all([
    tx.liveSession.groupBy({
      by: ['instructorId'],
      where: { instructorId: { in: ids }, ...tenant, ...dateRange(query, 'scheduledAt') },
      _count: { _all: true },
    }),
    tx.liveSession.groupBy({
      by: ['instructorId', 'status'],
      where: { instructorId: { in: ids }, ...tenant, ...dateRange(query, 'scheduledAt') },
      _count: { _all: true },
    }),
    tx.liveAttendance.findMany({
      where: {
        ...tenant,
        role: 'LEARNER',
        session: { instructorId: { in: ids }, ...dateRange(query, 'scheduledAt') },
      },
      select: { userId: true, session: { select: { instructorId: true, schoolId: true } } },
    }),
    tx.courseRun.findMany({
      where: {
        ...tenant,
        ...(query.courseId ? { courseId: query.courseId } : {}),
        OR: [
          { leadInstructorId: { in: ids } },
          { instructors: { some: { userId: { in: ids } } } },
        ],
      },
      select: {
        id: true,
        schoolId: true,
        leadInstructorId: true,
        instructors: { select: { userId: true } },
      },
    }),
  ]);
  for (const row of sessions) get(row.instructorId).sessions = row._count._all;
  for (const row of sessionStatuses) {
    if (row.status === 'ENDED') get(row.instructorId).ended = row._count._all;
  }
  for (const row of attendance) {
    const value = get(row.session.instructorId);
    value.attended.add(row.userId);
    value.schools.add(row.session.schoolId);
  }

  const runInstructors = new Map<string, string[]>();
  for (const run of runs) {
    const instructorIds = [...new Set([run.leadInstructorId, ...run.instructors.map((row) => row.userId)])];
    runInstructors.set(run.id, instructorIds);
    for (const instructorId of instructorIds) {
      const value = get(instructorId);
      value.runs.add(run.id);
      value.schools.add(run.schoolId);
    }
  }
  const runIds = [...runInstructors.keys()];
  if (runIds.length > 0) {
    const completedRange = dateFilter(query);
    const [members, attempts] = await Promise.all([
      tx.courseRunMember.findMany({
        where: { courseRunId: { in: runIds } },
        select: { courseRunId: true, studentId: true },
      }),
      tx.attemptRun.findMany({
        where: {
          courseRunId: { in: runIds },
          resultStatus: ActivityResultStatus.GRADED,
          ...(Object.keys(completedRange).length > 0 ? { completedAt: completedRange } : {}),
        },
        select: { courseRunId: true, scorePercent: true },
      }),
    ]);
    for (const member of members) {
      for (const instructorId of runInstructors.get(member.courseRunId) ?? []) {
        get(instructorId).runLearners.add(member.studentId);
      }
    }
    for (const attempt of attempts) {
      if (!attempt.courseRunId) continue;
      for (const instructorId of runInstructors.get(attempt.courseRunId) ?? []) {
        const value = get(instructorId);
        value.attempts += 1;
        if (attempt.scorePercent !== null) {
          value.scoreSum += attempt.scorePercent;
          value.graded += 1;
        }
      }
    }
  }

  const schoolNames = await nameMap(tx, 'school', [...new Set([...stats.values()].flatMap((row) => [...row.schools]))]);
  const rows: ReportRow[] = users.map((user) => {
    const value = stats.get(user.id);
    const schools = [...(value?.schools ?? [])];
    return {
      instructorName: user.name,
      schoolName:
        schools.length === 1
          ? (schoolNames.get(schools[0]) ?? '')
          : schools.length > 1
            ? 'مدارس متعددة'
            : '',
      sessions: value?.sessions ?? 0,
      endedSessions: value?.ended ?? 0,
      attendedLearners: value?.attended.size ?? 0,
      runs: value?.runs.size ?? 0,
      runLearners: value?.runLearners.size ?? 0,
      gradedAttempts: value?.graded ?? 0,
      averageScorePct: value?.graded ? numeric(value.scoreSum / value.graded) : 0,
    };
  });
  return { rows, total };
}

async function sessionsReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const where: Prisma.LiveSessionWhereInput = {
    ...(schoolId ? { schoolId } : {}),
    ...(query.courseRunId ? { courseRunId: query.courseRunId } : {}),
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...(query.instructorId ? { instructorId: query.instructorId } : {}),
    ...dateRange(query, 'scheduledAt'),
  };
  const [sessions, total] = await Promise.all([
    tx.liveSession.findMany({
      where,
      ...pageSkipTake(query),
      orderBy: { scheduledAt: 'desc' },
      select: {
        id: true,
        schoolId: true,
        courseId: true,
        courseRunId: true,
        instructorId: true,
        scheduledAt: true,
        status: true,
        durationMinutes: true,
        recordingKey: true,
      },
    }),
    tx.liveSession.count({ where }),
  ]);
  const ids = sessions.map((session) => session.id);
  const [schools, courses, runs, instructors, attendance, launches, attempts] = await Promise.all([
    nameMap(tx, 'school', sessions.map((session) => session.schoolId)),
    nameMap(tx, 'course', sessions.map((session) => session.courseId)),
    nameMap(tx, 'courseRun', sessions.map((session) => session.courseRunId).filter((id): id is string => Boolean(id))),
    nameMap(tx, 'user', sessions.map((session) => session.instructorId)),
    tx.liveAttendance.groupBy({
      by: ['sessionId', 'role'],
      where: { sessionId: { in: ids } },
      _count: { _all: true },
    }),
    tx.liveActivityLaunch.groupBy({
      by: ['sessionId'],
      where: { sessionId: { in: ids } },
      _count: { _all: true },
    }),
    tx.attemptRun.findMany({
      where: {
        liveSessionId: { in: ids },
        resultStatus: ActivityResultStatus.GRADED,
      },
      select: { liveSessionId: true, scorePercent: true },
    }),
  ]);

  const attemptStats = new Map<string, { count: number; sum: number; scored: number }>();
  for (const attempt of attempts) {
    if (!attempt.liveSessionId) continue;
    const stats = attemptStats.get(attempt.liveSessionId) ?? { count: 0, sum: 0, scored: 0 };
    stats.count += 1;
    if (attempt.scorePercent !== null) {
      stats.sum += attempt.scorePercent;
      stats.scored += 1;
    }
    attemptStats.set(attempt.liveSessionId, stats);
  }
  const averageScore = (sessionId: string): number => {
    const stats = attemptStats.get(sessionId);
    return stats?.scored ? numeric(stats.sum / stats.scored) : 0;
  };

  const rows: ReportRow[] = sessions.map((session) => ({
    scheduledAt: dateTime(session.scheduledAt),
    schoolName: schools.get(session.schoolId) ?? '',
    courseTitle: courses.get(session.courseId) ?? '',
    runName: session.courseRunId ? (runs.get(session.courseRunId) ?? '') : '',
    instructorName: instructors.get(session.instructorId) ?? '',
    status:
      session.status === 'SCHEDULED'
        ? 'مجدول'
        : session.status === 'LIVE'
          ? 'جارٍ'
          : session.status === 'ENDED'
            ? 'منتهٍ'
            : 'ملغي',
    durationMinutes: session.durationMinutes,
    attendance: attendance
      .filter((row) => row.sessionId === session.id)
      .reduce((sum, row) => sum + row._count._all, 0),
    learners: attendance
      .filter((row) => row.sessionId === session.id && row.role === 'LEARNER')
      .reduce((sum, row) => sum + row._count._all, 0),
    activityLaunches: launches.find((row) => row.sessionId === session.id)?._count._all ?? 0,
    gradedAttempts: attemptStats.get(session.id)?.count ?? 0,
    averageScorePct: averageScore(session.id),
    hasRecording: Boolean(session.recordingKey),
  }));
  return { rows, total };
}

type ActivityGroup = {
  kind: string;
  title: string;
  mode: string;
  questionCount: number;
  attempts: number;
  graded: number;
  pending: number;
  scoreSum: number;
  lastAt: Date;
};

async function activitiesReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const rows = await tx.attemptRun.findMany({
    where: {
      AND: [await attemptWhere(tx, schoolId, query), { lesson: { kind: LessonKind.ACTIVITY } }],
    },
    select: {
      lessonId: true,
      mode: true,
      definitionSnapshot: true,
      scorePercent: true,
      resultStatus: true,
      startedAt: true,
      completedAt: true,
    },
    orderBy: { startedAt: 'desc' },
  });
  const groups = new Map<string, ActivityGroup>();
  for (const row of rows) {
    const meta = snapshotMeta(row.definitionSnapshot);
    const kind = meta.kind ?? 'ACTIVITY';
    const title = meta.title ?? 'نشاط محفوظ';
    // Frozen snapshots may have no title; the lesson id keeps two activities
    // with the same kind/mode from being merged into one row.
    const key = `${row.lessonId ?? ''}|${kind}|${title}|${row.mode}`;
    const group = groups.get(key) ?? {
      kind,
      title,
      mode: row.mode,
      questionCount: meta.questionCount,
      attempts: 0,
      graded: 0,
      pending: 0,
      scoreSum: 0,
      lastAt: row.completedAt ?? row.startedAt,
    };
    group.attempts += 1;
    if (row.resultStatus === ActivityResultStatus.GRADED) {
      group.graded += 1;
      if (row.scorePercent !== null) group.scoreSum += row.scorePercent;
    }
    if (
      row.resultStatus === ActivityResultStatus.PENDING ||
      row.resultStatus === ActivityResultStatus.POLL
    ) {
      group.pending += 1;
    }
    const at = row.completedAt ?? row.startedAt;
    if (at > group.lastAt) group.lastAt = at;
    groups.set(key, group);
  }
  const sorted = [...groups.values()].sort(
    (left, right) => right.attempts - left.attempts || left.title.localeCompare(right.title),
  );
  return {
    total: sorted.length,
    rows: sorted
      .slice((query.page - 1) * query.pageSize, query.page * query.pageSize)
      .map((group) => ({
        activityKind: group.kind,
        activityTitle: group.title,
        questionCount: group.questionCount,
        mode: group.mode,
        attempts: group.attempts,
        graded: group.graded,
        pending: group.pending,
        averageScorePct: group.graded ? numeric(group.scoreSum / group.graded) : 0,
        lastAttemptAt: date(group.lastAt),
      })),
  };
}

async function groupsReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  let runIdsFromClass: string[] | undefined;
  if (query.classGroupId) {
    runIdsFromClass = [
      ...new Set((await frozenPairs(tx, { schoolId, classGroupId: query.classGroupId })).map((pair) => pair.courseRunId)),
    ];
  }
  const where: Prisma.CourseRunWhereInput = {
    ...(schoolId ? { schoolId } : {}),
    ...(query.courseRunId ? { id: query.courseRunId } : {}),
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...(runIdsFromClass ? { id: { in: runIdsFromClass } } : {}),
    ...(query.instructorId
      ? {
          OR: [
            { leadInstructorId: query.instructorId },
            { instructors: { some: { userId: query.instructorId } } },
          ],
        }
      : {}),
    ...dateRange(query, 'createdAt'),
  };
  const [runs, total] = await Promise.all([
    tx.courseRun.findMany({
      where,
      ...pageSkipTake(query),
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        period: true,
        status: true,
        schoolId: true,
        courseId: true,
        leadInstructorId: true,
      },
    }),
    tx.courseRun.count({ where }),
  ]);
  const ids = runs.map((run) => run.id);
  const [schools, courses, instructors, members, progress, attempts, sessions, attendance] =
    await Promise.all([
      nameMap(tx, 'school', runs.map((run) => run.schoolId)),
      nameMap(tx, 'course', runs.map((run) => run.courseId)),
      nameMap(tx, 'user', runs.map((run) => run.leadInstructorId)),
      tx.courseRunMember.groupBy({
        by: ['courseRunId', 'sourceClassGroupId'],
        where: { courseRunId: { in: ids } },
        _count: { _all: true },
      }),
      tx.progress.groupBy({
        by: ['courseRunId'],
        where: { courseRunId: { in: ids } },
        _count: { _all: true },
        _avg: { pct: true },
      }),
      tx.attemptRun.groupBy({
        by: ['courseRunId'],
        where: {
          courseRunId: { in: ids },
          resultStatus: ActivityResultStatus.GRADED,
        },
        _count: { _all: true },
        _avg: { scorePercent: true },
      }),
      tx.liveSession.groupBy({
        by: ['courseRunId'],
        where: { courseRunId: { in: ids } },
        _count: { _all: true },
      }),
      tx.liveAttendance.groupBy({
        by: ['courseRunId'],
        where: { courseRunId: { in: ids }, role: 'LEARNER' },
        _count: { _all: true },
      }),
    ]);

  const rows: ReportRow[] = runs.map((run) => {
    const runMembers = members.filter((member) => member.courseRunId === run.id);
    return {
      runName: run.name,
      schoolName: schools.get(run.schoolId) ?? '',
      courseTitle: courses.get(run.courseId) ?? '',
      period: run.period ?? '',
      status: runStatusLabel[run.status],
      leadInstructorName: instructors.get(run.leadInstructorId) ?? '',
      members: runMembers.reduce((sum, member) => sum + member._count._all, 0),
      classDerived: runMembers
        .filter((member) => member.sourceClassGroupId !== null)
        .reduce((sum, member) => sum + member._count._all, 0),
      direct: runMembers
        .filter((member) => member.sourceClassGroupId === null)
        .reduce((sum, member) => sum + member._count._all, 0),
      averageProgressPct: numeric(progress.find((row) => row.courseRunId === run.id)?._avg.pct),
      gradedAttempts: attempts.find((row) => row.courseRunId === run.id)?._count._all ?? 0,
      averageScorePct: numeric(attempts.find((row) => row.courseRunId === run.id)?._avg.scorePercent),
      sessions: sessions.find((row) => row.courseRunId === run.id)?._count._all ?? 0,
      attendance: attendance.find((row) => row.courseRunId === run.id)?._count._all ?? 0,
    };
  });
  return { rows, total };
}

async function financialReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const where: Prisma.InvoiceWhereInput = {
    ...(schoolId ? { schoolId } : {}),
    ...(query.courseId ? { offer: { items: { some: { courseId: query.courseId } } } } : {}),
    ...dateRange(query, 'createdAt'),
  };
  const [invoices, total] = await Promise.all([
    tx.invoice.findMany({
      where,
      ...pageSkipTake(query),
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        schoolId: true,
        number: true,
        status: true,
        issuedAt: true,
        dueAt: true,
        subtotalHalalas: true,
        discountHalalas: true,
        vatAmountHalalas: true,
        totalHalalas: true,
        paidAmountHalalas: true,
        _count: { select: { installments: true } },
      },
    }),
    tx.invoice.count({ where }),
  ]);
  const schools = await nameMap(tx, 'school', invoices.map((invoice) => invoice.schoolId));
  const approved = await tx.installment.groupBy({
    by: ['invoiceId'],
    where: {
      invoiceId: { in: invoices.map((invoice) => invoice.id) },
      approvalStatus: PaymentApprovalStatus.APPROVED,
    },
    _count: { _all: true },
  });
  const rows: ReportRow[] = invoices.map((invoice) => ({
    schoolName: schools.get(invoice.schoolId) ?? '',
    invoiceNumber: invoice.number,
    status: invoiceStatusLabel[invoice.status],
    issuedAt: date(invoice.issuedAt),
    dueAt: date(invoice.dueAt),
    subtotalSar: money(invoice.subtotalHalalas),
    discountSar: money(invoice.discountHalalas),
    vatSar: money(invoice.vatAmountHalalas),
    totalSar: money(invoice.totalHalalas),
    paidSar: money(invoice.paidAmountHalalas),
    balanceSar: money(Math.max(0, invoice.totalHalalas - invoice.paidAmountHalalas)),
    installments: invoice._count.installments,
    approvedInstallments: approved.find((row) => row.invoiceId === invoice.id)?._count._all ?? 0,
  }));
  return { rows, total };
}

async function licensingReport(tx: Tx, schoolId: string | null, query: ReportQuery): Promise<RowResult> {
  const where: Prisma.LicenseWhereInput = {
    ...(schoolId ? { schoolId } : {}),
    ...(query.courseId ? { courseId: query.courseId } : {}),
    ...dateRange(query, 'expiresAt'),
  };
  const [licenses, total] = await Promise.all([
    tx.license.findMany({
      where,
      ...pageSkipTake(query),
      orderBy: { expiresAt: 'asc' },
      select: {
        id: true,
        schoolId: true,
        courseId: true,
        seats: true,
        status: true,
        activatedAt: true,
        expiresAt: true,
        contract: {
          select: {
            number: true,
            status: true,
            renewedFrom: { select: { number: true } },
            _count: { select: { renewals: true } },
          },
        },
      },
    }),
    tx.license.count({ where }),
  ]);
  const [schools, courses] = await Promise.all([
    nameMap(tx, 'school', licenses.map((license) => license.schoolId)),
    nameMap(tx, 'course', licenses.map((license) => license.courseId)),
  ]);
  // Reuse the billing capacity calculation: active direct/class assignments,
  // deduplicated per school and course. Frozen run members are not assignments.
  const pairs = [
    ...new Map(
      licenses.map((license) => [
        `${license.schoolId}|${license.courseId}`,
        { schoolId: license.schoolId, courseId: license.courseId },
      ]),
    ).values(),
  ];
  const assignedCounts = await Promise.all(
    pairs.map(async (pair) => {
      const studentIds = await listEffectiveStudentIds(tx, pair.schoolId, pair.courseId);
      return [`${pair.schoolId}|${pair.courseId}`, studentIds.length] as const;
    }),
  );
  const assigned = new Map(assignedCounts);

  const rows: ReportRow[] = licenses.map((license) => ({
    schoolName: schools.get(license.schoolId) ?? '',
    courseTitle: courses.get(license.courseId) ?? '',
    status: licenseStatusLabel[license.status],
    seats: license.seats,
    assignedSeats: assigned.get(`${license.schoolId}|${license.courseId}`) ?? 0,
    activatedAt: date(license.activatedAt),
    expiresAt: date(license.expiresAt),
    contractNumber: license.contract?.number ?? '',
    contractStatus: license.contract ? contractStatusLabel[license.contract.status] : '',
    renewalCount: license.contract?._count.renewals ?? 0,
  }));
  return { rows, total };
}

const BUILDERS: Record<ReportKind, (tx: Tx, schoolId: string | null, query: ReportQuery) => Promise<RowResult>> = {
  students: studentsReport,
  schools: schoolsReport,
  classes: classesReport,
  courses: coursesReport,
  instructors: instructorsReport,
  sessions: sessionsReport,
  activities: activitiesReport,
  groups: groupsReport,
  financial: financialReport,
  licensing: licensingReport,
};

/** One read-only dispatcher; all reports share scope, paging and column metadata. */
export async function getReport(
  auth: AuthContext,
  kind: ReportKind,
  query: ReportQuery,
): Promise<ReportResult> {
  const schoolId = resolveReportScope(auth, query, kind);
  return withSystem(async (tx) => {
    const { rows, total } = await BUILDERS[kind](tx, schoolId, query);
    return { ...paginate(rows, total, query), kind, columns: COLUMNS[kind] };
  });
}

/** Complete filtered aggregates for visualizations; the table contract stays paginated. */
export async function getReportSummary(
  auth: AuthContext,
  kind: ReportKind,
  query: ReportQuery,
): Promise<ReportSummary> {
  const paged = { ...query, page: 1, pageSize: MAX_PAGE_SIZE };
  const first = await getReport(auth, kind, paged);
  const rows = [...first.items];
  for (let page = 2; page <= first.totalPages; page += 1) {
    rows.push(...(await getReport(auth, kind, { ...paged, page })).items);
  }
  return summarizeReport(kind, rows, first.total);
}

/** Every row is built from an explicit whitelist, then serialised by the shared CSV helper. */
export async function exportReportCsv(
  auth: AuthContext,
  kind: ReportKind,
  query: ReportQuery,
): Promise<string> {
  const schoolId = resolveReportScope(auth, query, kind);
  const columns = COLUMNS[kind];
  const paged = { ...query, page: 1, pageSize: MAX_PAGE_SIZE };
  const first = await getReport(auth, kind, paged);
  const items = [...first.items];
  for (let page = 2; page <= first.totalPages; page += 1) {
    items.push(...(await getReport(auth, kind, { ...paged, page })).items);
  }
  const csv = toCsv(
    columns.map((entry) => entry.label),
    items.map((row) => columns.map((entry) => row[entry.key] ?? '')),
  );
  await withSystem(async (tx) => {
    await writeAudit(tx, {
      actorId: auth.userId,
      action: 'ADMIN_EXPORTED',
      targetType: 'Report',
      targetId: kind,
      ...(schoolId ? { schoolId } : {}),
      metadata: { kind, rows: items.length },
    });
  });
  return csv;
}
