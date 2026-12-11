-- Unified platform PR-2: course entitlements (the individual access authority)
-- plus direct-tenant isolation policies (plan D11). All changes are additive;
-- existing policies are never modified.

CREATE TYPE "EntitlementSource" AS ENUM ('ORDER', 'MANUAL');

CREATE TABLE "CourseEntitlement" (
    "id" UUID NOT NULL,
    "grantKey" TEXT NOT NULL,
    "learnerProfileId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "source" "EntitlementSource" NOT NULL,
    "sourceSeatId" UUID,
    "sourceRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revocationReason" TEXT,

    CONSTRAINT "CourseEntitlement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CourseEntitlement_grantKey_key" ON "CourseEntitlement"("grantKey");
CREATE UNIQUE INDEX "CourseEntitlement_sourceSeatId_key" ON "CourseEntitlement"("sourceSeatId");
CREATE INDEX "CourseEntitlement_learnerProfileId_courseId_idx" ON "CourseEntitlement"("learnerProfileId", "courseId");
CREATE INDEX "CourseEntitlement_expiresAt_idx" ON "CourseEntitlement"("expiresAt");
CREATE INDEX "CourseEntitlement_courseId_idx" ON "CourseEntitlement"("courseId");

ALTER TABLE "CourseEntitlement" ADD CONSTRAINT "CourseEntitlement_learnerProfileId_fkey" FOREIGN KEY ("learnerProfileId") REFERENCES "LearnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseEntitlement" ADD CONSTRAINT "CourseEntitlement_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Entitlement writes are platform-context only (provisioning/revocation run
-- withSystem). Direct-tenant learners may READ the rows they own so the
-- resolver and discovery work inside their own RLS context; the owner-read
-- policies below AND/OR-combine permissively with the platform policy.
GRANT SELECT, INSERT, UPDATE, DELETE ON "CourseEntitlement" TO alif_app;
ALTER TABLE "CourseEntitlement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseEntitlement" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_entitlement_platform ON "CourseEntitlement"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

-- Direct-tenant isolation (plan D11): within the compatibility tenant the
-- database itself confines every learner to rows they own. RESTRICTIVE
-- policies AND-combine with the existing permissive ones, so school tenants
-- (app.is_direct stays off) and platform/system contexts are unaffected.
CREATE OR REPLACE FUNCTION app_is_direct() RETURNS boolean
  LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.is_direct', true), '') = 'on' $$;

/**
 * Text form of the current user id for direct-tenant ownership checks.
 * Deliberately avoids app_current_user_id()'s uuid cast: an unexpected
 * context value must simply match nothing, never throw on every query.
 */
CREATE FUNCTION app_direct_user_ref() RETURNS text
  LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.current_user_id', true), '') $$;

-- Learners read their own profiles' rows under a direct-tenant session.
CREATE POLICY learner_profile_owner_read ON "LearnerProfile" FOR SELECT
  USING (app_is_platform() OR (app_is_direct() AND "userId"::text = app_direct_user_ref()));

CREATE POLICY course_entitlement_owner_read ON "CourseEntitlement" FOR SELECT
  USING (
    app_is_platform()
    OR (
      app_is_direct()
      AND EXISTS (
        SELECT 1 FROM "LearnerProfile" lp
        WHERE lp."id" = "CourseEntitlement"."learnerProfileId"
          AND lp."userId"::text = app_direct_user_ref()
      )
    )
  );

CREATE POLICY direct_user_isolation ON "User" AS RESTRICTIVE
  FOR ALL USING (NOT app_is_direct() OR app_is_platform() OR "id"::text = app_direct_user_ref())
  WITH CHECK (NOT app_is_direct() OR app_is_platform() OR "id"::text = app_direct_user_ref());

CREATE POLICY direct_attempt_isolation ON "Attempt" AS RESTRICTIVE
  FOR ALL USING (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref())
  WITH CHECK (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref());

CREATE POLICY direct_attempt_run_isolation ON "AttemptRun" AS RESTRICTIVE
  FOR ALL USING (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref())
  WITH CHECK (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref());

CREATE POLICY direct_submission_isolation ON "Submission" AS RESTRICTIVE
  FOR ALL USING (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref())
  WITH CHECK (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref());

CREATE POLICY direct_lesson_completion_isolation ON "LessonCompletion" AS RESTRICTIVE
  FOR ALL USING (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref())
  WITH CHECK (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref());

CREATE POLICY direct_progress_isolation ON "Progress" AS RESTRICTIVE
  FOR ALL USING (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref())
  WITH CHECK (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref());

CREATE POLICY direct_achievement_isolation ON "StudentAchievement" AS RESTRICTIVE
  FOR ALL USING (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref())
  WITH CHECK (NOT app_is_direct() OR app_is_platform() OR "studentId"::text = app_direct_user_ref());
