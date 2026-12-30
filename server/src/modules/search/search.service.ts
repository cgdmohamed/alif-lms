import {
  CourseStatus,
  InvoiceStatus,
  MembershipRole,
  MembershipStatus,
  SchoolStatus,
} from '@prisma/client';
import { withDb, type DbContext } from '../../db.js';
import type { AuthContext } from '../../types/auth.js';
import { publicMediaUrl } from '../library/video-upload.js';

const GROUP_LIMIT = 8;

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
  status: MembershipStatus;
  createdAt: Date;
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
  status: SchoolStatus;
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

/**
 * One compact, role-scoped search across the entities the admin UI can open.
 * RLS confines school users to their own tenant; the role checks below decide
 * which categories a caller is allowed to search at all.
 */
export async function search(query: string, auth: AuthContext): Promise<SearchResult> {
  const isOwner = auth.globalRole === 'PLATFORM_OWNER';
  const isSchoolAdmin = auth.schoolRole === MembershipRole.SCHOOL_ADMIN;
  const isTeacher = auth.schoolRole === MembershipRole.SCHOOL_TEACHER;
  const isPlatformInstructor = auth.globalRole === 'PLATFORM_INSTRUCTOR';

  const ctx: DbContext = {
    userId: auth.userId,
    schoolId: auth.schoolId,
    schoolRole: auth.schoolRole,
    isPlatform: isOwner,
  };

  const groups: SearchResult['groups'] = {
    courses: [],
    students: [],
    trainers: [],
    invoices: [],
    schools: [],
  };

  return withDb(ctx, async (tx) => {
    const text = { contains: query, mode: 'insensitive' as const };

    // Published courses for school users; drafts are owner-only.
    if (isOwner || isSchoolAdmin || isTeacher || isPlatformInstructor) {
      const rows = await tx.course.findMany({
        where: {
          ...(isOwner ? {} : { status: CourseStatus.PUBLISHED }),
          OR: [{ title: text }, { targetAudience: text }, { description: text }],
        },
        select: {
          id: true,
          title: true,
          status: true,
          targetAudience: true,
          coverUrl: true,
          coverKey: true,
        },
        orderBy: { createdAt: 'desc' },
        take: GROUP_LIMIT,
      });
      groups.courses = rows.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        targetAudience: row.targetAudience,
        coverUrl: row.coverKey ? publicMediaUrl(row.coverKey) : row.coverUrl,
      }));
    }

    // Students and school trainers are available to platform owners and school staff.
    if (isOwner || isSchoolAdmin || isTeacher) {
      const schoolFilter = isOwner ? {} : { schoolId: auth.schoolId ?? '' };
      const seesCodes = isOwner || isSchoolAdmin;
      const [students, trainers] = await Promise.all([
        tx.schoolMembership.findMany({
          where: {
            ...schoolFilter,
            role: MembershipRole.STUDENT,
            OR: [
              { user: { is: { OR: [{ name: text }, { email: text }] } } },
              ...(seesCodes ? [{ studentCode: text }] : []),
              { classGroup: { is: { name: text } } },
            ],
          },
          select: {
            id: true,
            schoolId: true,
            studentCode: true,
            user: { select: { name: true, email: true } },
            classGroup: { select: { name: true } },
            school: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: GROUP_LIMIT,
        }),
        tx.schoolMembership.findMany({
          where: {
            ...schoolFilter,
            role: { in: [MembershipRole.SCHOOL_ADMIN, MembershipRole.SCHOOL_TEACHER] },
            OR: [
              { user: { is: { OR: [{ name: text }, { email: text }] } } },
              { school: { is: { name: text } } },
            ],
          },
          select: {
            id: true,
            schoolId: true,
            role: true,
            status: true,
            createdAt: true,
            user: { select: { id: true, name: true, email: true } },
            school: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: GROUP_LIMIT,
        }),
      ]);

      groups.students = students.map((row) => ({
        membershipId: row.id,
        schoolId: row.schoolId,
        name: row.user.name,
        email: row.user.email,
        studentCode: seesCodes ? row.studentCode : null,
        className: row.classGroup?.name ?? null,
        schoolName: row.school.name,
      }));
      groups.trainers = trainers.map((row) => ({
        membershipId: row.id,
        schoolId: row.schoolId,
        userId: row.user.id,
        name: row.user.name,
        email: row.user.email,
        role: row.role,
        status: row.status,
        createdAt: row.createdAt,
        schoolName: row.school.name,
      }));
    }

    // Billing and school records are hidden from teachers and platform instructors.
    if (isOwner || isSchoolAdmin) {
      const [invoices, schools] = await Promise.all([
        tx.invoice.findMany({
          where: {
            OR: [{ number: text }, { school: { is: { name: text } } }],
          },
          select: {
            id: true,
            number: true,
            status: true,
            totalHalalas: true,
            school: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: GROUP_LIMIT,
        }),
        tx.school.findMany({
          where: { OR: [{ name: text }, { code: text }] },
          select: { id: true, name: true, code: true, status: true },
          orderBy: { createdAt: 'desc' },
          take: GROUP_LIMIT,
        }),
      ]);

      groups.invoices = invoices.map((row) => ({
        id: row.id,
        number: row.number,
        status: row.status,
        totalHalalas: row.totalHalalas,
        schoolName: row.school.name,
      }));
      groups.schools = schools.map((row) => ({
        id: row.id,
        name: row.name,
        code: row.code,
        status: row.status,
      }));
    }

    return { query, groups };
  });
}
