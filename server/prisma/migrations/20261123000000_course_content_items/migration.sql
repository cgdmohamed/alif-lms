-- Course content items: lessons, quizzes and assignments share the module ordering.
CREATE TYPE "LessonKind" AS ENUM ('LESSON', 'QUIZ', 'ASSIGNMENT');
CREATE TYPE "SubmissionType" AS ENUM ('TEXT', 'FILE', 'BOTH');
CREATE TYPE "SubmissionStatus" AS ENUM ('SUBMITTED', 'GRADED', 'RETURNED');

ALTER TABLE "Lesson"
  ADD COLUMN "kind" "LessonKind" NOT NULL DEFAULT 'LESSON',
  ADD COLUMN "instructions" TEXT,
  ADD COLUMN "dueAt" TIMESTAMP(3),
  ADD COLUMN "submissionType" "SubmissionType" NOT NULL DEFAULT 'BOTH',
  ADD COLUMN "maxPoints" INTEGER,
  ADD COLUMN "timeLimitMinutes" INTEGER;

CREATE TABLE "Submission" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "text" TEXT,
    "fileKey" TEXT,
    "fileName" TEXT,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'SUBMITTED',
    "points" INTEGER,
    "feedback" TEXT,
    "gradedById" UUID,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "gradedAt" TIMESTAMP(3),

    CONSTRAINT "Submission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Submission_lessonId_studentId_key" ON "Submission"("lessonId", "studentId");
CREATE INDEX "Submission_schoolId_lessonId_idx" ON "Submission"("schoolId", "lessonId");

ALTER TABLE "Submission" ADD CONSTRAINT "Submission_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_gradedById_fkey" FOREIGN KEY ("gradedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Submissions are tenant-scoped like the other school-owned tables.
ALTER TABLE "Submission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Submission" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Submission"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());
