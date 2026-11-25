-- Classroom interaction: Q&A, hand-raising, moderation audit and removed flag.
CREATE TYPE "LiveQuestionStatus" AS ENUM ('PENDING', 'ANSWERED', 'HIDDEN', 'REMOVED');
CREATE TYPE "LiveModerationActionType" AS ENUM (
  'QUESTION_ANSWERED', 'QUESTION_HIDDEN', 'QUESTION_REMOVED',
  'HAND_CLEARED', 'PARTICIPANT_REMOVED'
);

ALTER TABLE "LiveAttendance" ADD COLUMN IF NOT EXISTS "removedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "LiveQuestion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "schoolId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "status" "LiveQuestionStatus" NOT NULL DEFAULT 'PENDING',
  "answer" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "answeredAt" TIMESTAMP(3),
  CONSTRAINT "LiveQuestion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "LiveQuestion_sessionId_createdAt_idx"
  ON "LiveQuestion"("sessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "LiveQuestion_schoolId_sessionId_status_idx"
  ON "LiveQuestion"("schoolId", "sessionId", "status");

CREATE TABLE IF NOT EXISTS "LiveHandRaise" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "schoolId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "raisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clearedAt" TIMESTAMP(3),
  CONSTRAINT "LiveHandRaise_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "LiveHandRaise_sessionId_userId_key"
  ON "LiveHandRaise"("sessionId", "userId");
CREATE INDEX IF NOT EXISTS "LiveHandRaise_sessionId_clearedAt_idx"
  ON "LiveHandRaise"("sessionId", "clearedAt");

CREATE TABLE IF NOT EXISTS "LiveModerationAction" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "schoolId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "targetUserId" UUID,
  "action" "LiveModerationActionType" NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LiveModerationAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "LiveModerationAction_sessionId_createdAt_idx"
  ON "LiveModerationAction"("sessionId", "createdAt");

ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveQuestion" ADD CONSTRAINT "LiveQuestion_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveHandRaise" ADD CONSTRAINT "LiveHandRaise_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveHandRaise" ADD CONSTRAINT "LiveHandRaise_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveHandRaise" ADD CONSTRAINT "LiveHandRaise_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LiveModerationAction" ADD CONSTRAINT "LiveModerationAction_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveModerationAction" ADD CONSTRAINT "LiveModerationAction_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveModerationAction" ADD CONSTRAINT "LiveModerationAction_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveModerationAction" ADD CONSTRAINT "LiveModerationAction_targetUserId_fkey"
  FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "LiveQuestion" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "LiveHandRaise" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "LiveModerationAction" TO alif_app;

-- Same tenant isolation as the other school-owned tables.
ALTER TABLE "LiveQuestion" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveQuestion" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LiveQuestion"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());

ALTER TABLE "LiveHandRaise" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveHandRaise" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LiveHandRaise"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());

ALTER TABLE "LiveModerationAction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveModerationAction" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LiveModerationAction"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());
