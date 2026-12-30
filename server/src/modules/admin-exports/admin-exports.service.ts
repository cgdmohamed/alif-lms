import { MembershipRole, type SchoolStatus } from '@prisma/client';
import { withSystem, type DbContext } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { writeAudit } from '../../utils/audit.js';
import { toCsv } from '../../utils/csv.js';
import { MAX_PAGE_SIZE, type Paginated } from '../../utils/pagination.js';
import type { ListMembersRole } from '../members/members.schemas.js';
import { listClasses, listMembers } from '../members/members.service.js';
import { listSchools } from '../schools/schools.service.js';
import type { ListStaffQuery } from '../staff/staff.schemas.js';
import { listStaff } from '../staff/staff.service.js';

export type ExportKind = 'STAFF' | 'SCHOOLS' | 'MEMBERS' | 'CLASSES' | 'STUDENT_CODES';

/** Walk an existing paginated list service so exports share its filters and guards. */
async function collectAll<T>(
  fetchPage: (page: number) => Promise<Paginated<T>>,
): Promise<T[]> {
  const first = await fetchPage(1);
  const items = [...first.items];
  const pages = Math.ceil(first.total / MAX_PAGE_SIZE);
  for (let page = 2; page <= pages; page += 1) {
    items.push(...(await fetchPage(page)).items);
  }
  return items;
}

const date = (value: string | Date | null) =>
  value ? new Date(value).toISOString().slice(0, 10) : '';

const roleLabel: Record<MembershipRole, string> = {
  [MembershipRole.SCHOOL_ADMIN]: 'أدمن المدرسة',
  [MembershipRole.SCHOOL_TEACHER]: 'معلم',
  [MembershipRole.STUDENT]: 'طالب',
};

const schoolStatusLabel: Record<SchoolStatus, string> = {
  ACTIVE: 'نشطة',
  SUSPENDED: 'موقوفة',
  CLOSED: 'مغلقة',
};

/** Audit each export without recording any exported payload, only its size. */
async function auditExport(
  auth: AuthContext,
  kind: ExportKind,
  rows: number,
  schoolId?: string,
): Promise<void> {
  await withSystem(async (tx) => {
    await writeAudit(tx, {
      actorId: auth.userId,
      action: 'ADMIN_EXPORTED',
      targetType: 'AdminExport',
      targetId: kind,
      ...(schoolId ? { schoolId } : {}),
      metadata: { kind, rows },
    });
  });
}

export async function exportStaffCsv(auth: AuthContext, query: ListStaffQuery): Promise<string> {
  const rows = await collectAll((page) =>
    listStaff({ ...query, page, pageSize: MAX_PAGE_SIZE }),
  );
  const csv = toCsv(
    ['الاسم', 'البريد الإلكتروني', 'الدور', 'الحالة', 'تاريخ الإنشاء'],
    rows.map((row) => [
      row.name,
      row.email,
      row.globalRoles.length ? row.globalRoles.join(' | ') : row.globalRole,
      row.active ? 'نشط' : 'غير نشط',
      date(row.createdAt),
    ]),
  );
  await auditExport(auth, 'STAFF', rows.length);
  return csv;
}

export async function exportSchoolsCsv(auth: AuthContext): Promise<string> {
  const rows = await collectAll((page) => listSchools({ page, pageSize: MAX_PAGE_SIZE }));
  const csv = toCsv(
    [
      'الاسم',
      'الكود',
      'الحالة',
      'رقم الضريبة',
      'العنوان',
      'عدد الأعضاء',
      'عدد التراخيص',
      'عدد الفواتير',
      'تاريخ الإنشاء',
    ],
    rows.map((row) => [
      row.name,
      row.code,
      schoolStatusLabel[row.status] ?? row.status,
      row.vatNumber ?? '',
      row.address ?? '',
      row._count.memberships,
      row._count.licenses,
      row._count.invoices,
      date(row.createdAt),
    ]),
  );
  await auditExport(auth, 'SCHOOLS', rows.length);
  return csv;
}

export async function exportMembersCsv(
  auth: AuthContext,
  ctx: DbContext,
  schoolId: string,
  role: ListMembersRole | undefined,
  classGroupId?: string,
): Promise<string> {
  const rows = await collectAll((page) =>
    listMembers(schoolId, ctx, role, { page, pageSize: MAX_PAGE_SIZE }, classGroupId),
  );
  const csv = toCsv(
    ['الاسم', 'البريد الإلكتروني', 'الدور', 'الحالة', 'الصف', 'تاريخ الانضمام'],
    rows.map((row) => [
      row.user.name,
      row.user.email,
      roleLabel[row.role] ?? row.role,
      row.status === 'ACTIVE' ? 'نشط' : 'غير نشط',
      row.classGroup?.name ?? '',
      date(row.createdAt),
    ]),
  );
  await auditExport(auth, 'MEMBERS', rows.length, schoolId);
  return csv;
}

/** Login codes for handing out. Separate from the member export, which never has them. */
export async function exportStudentCodesCsv(
  auth: AuthContext,
  ctx: DbContext,
  schoolId: string,
  classGroupId?: string,
): Promise<string> {
  const students = await collectAll((page) =>
    listMembers(schoolId, ctx, MembershipRole.STUDENT, { page, pageSize: MAX_PAGE_SIZE }, classGroupId),
  );
  const rows = students.filter((row) => row.status === 'ACTIVE' && row.studentCode);
  const csv = toCsv(
    ['الاسم', 'البريد الإلكتروني', 'الصف', 'رمز الدخول'],
    rows.map((row) => [row.user.name, row.user.email, row.classGroup?.name ?? '', row.studentCode]),
  );
  await auditExport(auth, 'STUDENT_CODES', rows.length, schoolId);
  return csv;
}

export async function exportClassesCsv(
  auth: AuthContext,
  ctx: DbContext,
  schoolId: string,
  q?: string,
): Promise<string> {
  const rows = await collectAll((page) =>
    listClasses(schoolId, ctx, { page, pageSize: MAX_PAGE_SIZE }, q),
  );
  const csv = toCsv(
    ['الاسم', 'المرحلة', 'عدد الطلاب', 'عدد التكليفات', 'تاريخ الإنشاء'],
    rows.map((row) => [
      row.name,
      row.grade ?? '',
      row.studentCount,
      row.assignmentCount,
      date(row.createdAt),
    ]),
  );
  await auditExport(auth, 'CLASSES', rows.length, schoolId);
  return csv;
}
