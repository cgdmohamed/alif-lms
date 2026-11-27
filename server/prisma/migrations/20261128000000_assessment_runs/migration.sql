-- Reusable activity runs and immutable snapshots. Existing Attempt rows are kept
-- and gain run linkage instead of being rewritten.

-- CreateEnum
CREATE TYPE "ExecutionMode" AS ENUM ('QUIZ', 'PRACTICE', 'LIVE');

-- CreateEnum
CREATE TYPE "ParticipantMode" AS ENUM ('INDIVIDUAL', 'GROUP');

-- CreateEnum
CREATE TYPE "ActivityResultStatus" AS ENUM ('GRADED', 'PENDING', 'POLL', 'UNANSWERED', 'INVALID');

-- DropForeignKey
ALTER TABLE "Attempt" DROP CONSTRAINT "Attempt_lessonId_fkey";

-- DropForeignKey
ALTER TABLE "Attempt" DROP CONSTRAINT "Attempt_questionId_fkey";

-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN     "answer" JSONB,
ADD COLUMN     "gradedAt" TIMESTAMP(3),
ADD COLUMN     "gradedById" UUID,
ADD COLUMN     "ordinal" INTEGER,
ADD COLUMN     "pointsEarned" INTEGER,
ADD COLUMN     "pointsPossible" INTEGER,
ADD COLUMN     "resultStatus" "ActivityResultStatus" NOT NULL DEFAULT 'GRADED',
ADD COLUMN     "runId" UUID,
ALTER COLUMN "lessonId" DROP NOT NULL,
ALTER COLUMN "questionId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "AttemptRun" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "lessonId" UUID,
    "liveSessionId" UUID,
    "mode" "ExecutionMode" NOT NULL,
    "participantMode" "ParticipantMode" NOT NULL DEFAULT 'INDIVIDUAL',
    "groupContext" JSONB,
    "contextKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "definitionSnapshot" JSONB NOT NULL,
    "answerSpecSnapshot" JSONB NOT NULL,
    "answerSnapshot" JSONB,
    "score" INTEGER NOT NULL DEFAULT 0,
    "maxScore" INTEGER NOT NULL DEFAULT 0,
    "scorePercent" INTEGER,
    "resultStatus" "ActivityResultStatus" NOT NULL DEFAULT 'GRADED',
    "feedback" TEXT,
    "gradedById" UUID,
    "gradedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AttemptRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LessonCompletion" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "sourceRunId" UUID,
    "mode" "ExecutionMode",
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LessonCompletion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AttemptRun_schoolId_studentId_startedAt_idx" ON "AttemptRun"("schoolId", "studentId", "startedAt");

-- CreateIndex
CREATE INDEX "AttemptRun_courseId_mode_startedAt_idx" ON "AttemptRun"("courseId", "mode", "startedAt");

-- CreateIndex
CREATE INDEX "AttemptRun_lessonId_mode_startedAt_idx" ON "AttemptRun"("lessonId", "mode", "startedAt");

-- CreateIndex
CREATE INDEX "AttemptRun_liveSessionId_startedAt_idx" ON "AttemptRun"("liveSessionId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AttemptRun_schoolId_studentId_contextKey_idempotencyKey_key" ON "AttemptRun"("schoolId", "studentId", "contextKey", "idempotencyKey");

-- CreateIndex
CREATE INDEX "LessonCompletion_schoolId_studentId_courseId_idx" ON "LessonCompletion"("schoolId", "studentId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "LessonCompletion_schoolId_studentId_lessonId_key" ON "LessonCompletion"("schoolId", "studentId", "lessonId");

-- CreateIndex
CREATE INDEX "Attempt_runId_ordinal_idx" ON "Attempt"("runId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "Attempt_runId_ordinal_key" ON "Attempt"("runId", "ordinal");

-- AddForeignKey
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_liveSessionId_fkey" FOREIGN KEY ("liveSessionId") REFERENCES "LiveSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_gradedById_fkey" FOREIGN KEY ("gradedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AttemptRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_gradedById_fkey" FOREIGN KEY ("gradedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonCompletion" ADD CONSTRAINT "LessonCompletion_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonCompletion" ADD CONSTRAINT "LessonCompletion_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonCompletion" ADD CONSTRAINT "LessonCompletion_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonCompletion" ADD CONSTRAINT "LessonCompletion_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonCompletion" ADD CONSTRAINT "LessonCompletion_sourceRunId_fkey" FOREIGN KEY ("sourceRunId") REFERENCES "AttemptRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant isolation for the two new school-owned tables.
ALTER TABLE "AttemptRun" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AttemptRun" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AttemptRun"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());

ALTER TABLE "LessonCompletion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LessonCompletion" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LessonCompletion"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());
