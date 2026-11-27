import { MembershipRole } from '@prisma/client';
import type { DbContext } from '../../db.js';
import { badRequest, forbidden } from '../../utils/http-error.js';

/** One authorization rule for assignment and activity-run grading. */
export function assertGrader(ctx: DbContext): void {
  const allowed =
    ctx.isPlatform ||
    ctx.schoolRole === MembershipRole.SCHOOL_ADMIN ||
    ctx.schoolRole === MembershipRole.SCHOOL_TEACHER;
  if (!allowed) throw forbidden('هذا الإجراء للمعلم أو مدير المدرسة فقط');
}

export function assertGradeWithinMax(points: number, maxPoints: number | null): void {
  if (maxPoints !== null && points > maxPoints) {
    throw badRequest('الدرجة تتجاوز الحد الأعلى');
  }
}
