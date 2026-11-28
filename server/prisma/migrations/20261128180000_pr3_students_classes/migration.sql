-- PR-3: additive transition snapshots for memberships and classes.
-- Status and grade reuse existing fields/enums; the full history stays in AuditLog.
ALTER TABLE "SchoolMembership"
  ADD COLUMN IF NOT EXISTS "statusReason" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "deactivatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "previousRole" "MembershipRole",
  ADD COLUMN IF NOT EXISTS "roleChangedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "previousClassGroupId" UUID,
  ADD COLUMN IF NOT EXISTS "previousGrade" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "academicPeriod" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "promotedAt" TIMESTAMP(3);

ALTER TABLE "ClassGroup"
  ADD COLUMN IF NOT EXISTS "previousName" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "previousGrade" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "academicPeriod" VARCHAR(50),
  ADD COLUMN IF NOT EXISTS "promotedAt" TIMESTAMP(3);
