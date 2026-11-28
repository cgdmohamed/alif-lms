-- PR-5: course execution runs, frozen training-group membership, and nullable
-- run attribution on existing execution history. All changes are additive.
CREATE TYPE "CourseRunStatus" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED');

CREATE TABLE "CourseRun" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "period" VARCHAR(50),
    "status" "CourseRunStatus" NOT NULL DEFAULT 'DRAFT',
    "leadInstructorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourseRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CourseRunMember" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "courseRunId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    -- Provenance only: no foreign key, so later class changes never mutate the run.
    "sourceClassGroupId" UUID,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseRunMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CourseRunInstructor" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "courseRunId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourseRunInstructor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CourseRunMember_courseRunId_studentId_key" ON "CourseRunMember"("courseRunId", "studentId");
CREATE INDEX "CourseRunMember_schoolId_studentId_idx" ON "CourseRunMember"("schoolId", "studentId");
CREATE INDEX "CourseRunMember_courseRunId_sourceClassGroupId_idx" ON "CourseRunMember"("courseRunId", "sourceClassGroupId");
CREATE UNIQUE INDEX "CourseRunInstructor_courseRunId_userId_key" ON "CourseRunInstructor"("courseRunId", "userId");
CREATE INDEX "CourseRunInstructor_schoolId_userId_idx" ON "CourseRunInstructor"("schoolId", "userId");
CREATE INDEX "CourseRun_schoolId_createdAt_idx" ON "CourseRun"("schoolId", "createdAt");
CREATE INDEX "CourseRun_schoolId_courseId_status_idx" ON "CourseRun"("schoolId", "courseId", "status");
CREATE INDEX "CourseRun_leadInstructorId_idx" ON "CourseRun"("leadInstructorId");

ALTER TABLE "CourseRun" ADD CONSTRAINT "CourseRun_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseRun" ADD CONSTRAINT "CourseRun_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseRun" ADD CONSTRAINT "CourseRun_leadInstructorId_fkey" FOREIGN KEY ("leadInstructorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CourseRunMember" ADD CONSTRAINT "CourseRunMember_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseRunMember" ADD CONSTRAINT "CourseRunMember_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseRunMember" ADD CONSTRAINT "CourseRunMember_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseRunInstructor" ADD CONSTRAINT "CourseRunInstructor_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseRunInstructor" ADD CONSTRAINT "CourseRunInstructor_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CourseRunInstructor" ADD CONSTRAINT "CourseRunInstructor_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nullable attribution: old rows stay untouched and run deletion keeps history.
ALTER TABLE "LiveSession" ADD COLUMN "courseRunId" UUID;
ALTER TABLE "AttemptRun" ADD COLUMN "courseRunId" UUID;
ALTER TABLE "LessonCompletion" ADD COLUMN "courseRunId" UUID;
ALTER TABLE "Progress" ADD COLUMN "courseRunId" UUID;
ALTER TABLE "LiveAttendance" ADD COLUMN "courseRunId" UUID;
ALTER TABLE "LiveAttendanceInterval" ADD COLUMN "courseRunId" UUID;

CREATE INDEX "LiveSession_courseRunId_scheduledAt_idx" ON "LiveSession"("courseRunId", "scheduledAt");
CREATE INDEX "AttemptRun_courseRunId_startedAt_idx" ON "AttemptRun"("courseRunId", "startedAt");
CREATE INDEX "LessonCompletion_courseRunId_lessonId_idx" ON "LessonCompletion"("courseRunId", "lessonId");
CREATE INDEX "Progress_courseRunId_idx" ON "Progress"("courseRunId");
CREATE INDEX "LiveAttendance_courseRunId_userId_idx" ON "LiveAttendance"("courseRunId", "userId");
CREATE INDEX "LiveAttendanceInterval_courseRunId_joinedAt_idx" ON "LiveAttendanceInterval"("courseRunId", "joinedAt");

ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LessonCompletion" ADD CONSTRAINT "LessonCompletion_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Progress" ADD CONSTRAINT "Progress_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LiveAttendance" ADD CONSTRAINT "LiveAttendance_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LiveAttendanceInterval" ADD CONSTRAINT "LiveAttendanceInterval_courseRunId_fkey" FOREIGN KEY ("courseRunId") REFERENCES "CourseRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- School-owned RLS: tenant reads through withDb, privileged writes through
-- withSystem after the route's school-admin/platform guard has passed.
GRANT SELECT, INSERT, UPDATE, DELETE ON "CourseRun" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "CourseRunMember" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "CourseRunInstructor" TO alif_app;

ALTER TABLE "CourseRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseRun" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_run_read ON "CourseRun"
  FOR SELECT USING (app_is_platform() OR "schoolId" = app_current_school_id());
CREATE POLICY course_run_write ON "CourseRun"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

ALTER TABLE "CourseRunMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseRunMember" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_run_member_read ON "CourseRunMember"
  FOR SELECT USING (app_is_platform() OR "schoolId" = app_current_school_id());
CREATE POLICY course_run_member_write ON "CourseRunMember"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

ALTER TABLE "CourseRunInstructor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourseRunInstructor" FORCE ROW LEVEL SECURITY;
CREATE POLICY course_run_instructor_read ON "CourseRunInstructor"
  FOR SELECT USING (app_is_platform() OR "schoolId" = app_current_school_id());
CREATE POLICY course_run_instructor_write ON "CourseRunInstructor"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
