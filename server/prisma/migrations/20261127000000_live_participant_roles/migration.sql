-- Live rooms track instructors (HOST) and learners (LEARNER) with one row each.
CREATE TYPE "LiveParticipantRole" AS ENUM ('HOST', 'COHOST', 'LEARNER');

ALTER TABLE "LiveAttendance" RENAME COLUMN "studentId" TO "userId";
ALTER TABLE "LiveAttendance"
  ADD COLUMN "role" "LiveParticipantRole" NOT NULL DEFAULT 'LEARNER';

-- Prisma derives compound unique/index names from field names, so align the
-- physical index names with the renamed column to keep generated queries valid.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'LiveAttendance_sessionId_studentId_key'
  ) THEN
    ALTER INDEX "LiveAttendance_sessionId_studentId_key"
      RENAME TO "LiveAttendance_sessionId_userId_key";
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'LiveAttendance_schoolId_studentId_joinedAt_idx'
  ) THEN
    ALTER INDEX "LiveAttendance_schoolId_studentId_joinedAt_idx"
      RENAME TO "LiveAttendance_schoolId_userId_joinedAt_idx";
  END IF;
END $$;
