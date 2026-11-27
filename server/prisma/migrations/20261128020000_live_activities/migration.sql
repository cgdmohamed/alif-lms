-- Live activity launches and device-scoped attendance intervals.

CREATE TABLE "LiveAttendanceInterval" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "LiveParticipantRole" NOT NULL DEFAULT 'LEARNER',
    "identity" TEXT NOT NULL,
    "deviceId" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    CONSTRAINT "LiveAttendanceInterval_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LiveAttendanceInterval_schoolId_userId_joinedAt_idx"
    ON "LiveAttendanceInterval"("schoolId", "userId", "joinedAt");
CREATE INDEX "LiveAttendanceInterval_sessionId_userId_joinedAt_idx"
    ON "LiveAttendanceInterval"("sessionId", "userId", "joinedAt");
CREATE INDEX "LiveAttendanceInterval_sessionId_identity_leftAt_idx"
    ON "LiveAttendanceInterval"("sessionId", "identity", "leftAt");

ALTER TABLE "LiveAttendanceInterval" ADD CONSTRAINT "LiveAttendanceInterval_schoolId_fkey"
    FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveAttendanceInterval" ADD CONSTRAINT "LiveAttendanceInterval_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveAttendanceInterval" ADD CONSTRAINT "LiveAttendanceInterval_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "LiveAttendanceInterval" TO alif_app;
ALTER TABLE "LiveAttendanceInterval" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveAttendanceInterval" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LiveAttendanceInterval"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());

CREATE TABLE "LiveActivityLaunch" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "launchedById" UUID NOT NULL,
    "config" JSONB NOT NULL,
    "answerSpec" JSONB NOT NULL,
    "participantMode" "ParticipantMode" NOT NULL,
    "groupContext" JSONB,
    "launchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    CONSTRAINT "LiveActivityLaunch_pkey" PRIMARY KEY ("id")
);

-- At most one open execution per session; replacing an activity closes the old one first.
CREATE UNIQUE INDEX "LiveActivityLaunch_sessionId_open_key"
    ON "LiveActivityLaunch"("sessionId") WHERE "closedAt" IS NULL;
CREATE INDEX "LiveActivityLaunch_schoolId_sessionId_launchedAt_idx"
    ON "LiveActivityLaunch"("schoolId", "sessionId", "launchedAt");
CREATE INDEX "LiveActivityLaunch_sessionId_closedAt_idx"
    ON "LiveActivityLaunch"("sessionId", "closedAt");

ALTER TABLE "AttemptRun" ADD COLUMN "liveLaunchId" UUID;
CREATE INDEX "AttemptRun_liveLaunchId_startedAt_idx"
    ON "AttemptRun"("liveLaunchId", "startedAt");

ALTER TABLE "LiveActivityLaunch" ADD CONSTRAINT "LiveActivityLaunch_schoolId_fkey"
    FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveActivityLaunch" ADD CONSTRAINT "LiveActivityLaunch_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveActivityLaunch" ADD CONSTRAINT "LiveActivityLaunch_lessonId_fkey"
    FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveActivityLaunch" ADD CONSTRAINT "LiveActivityLaunch_launchedById_fkey"
    FOREIGN KEY ("launchedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AttemptRun" ADD CONSTRAINT "AttemptRun_liveLaunchId_fkey"
    FOREIGN KEY ("liveLaunchId") REFERENCES "LiveActivityLaunch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "LiveActivityLaunch" TO alif_app;
ALTER TABLE "LiveActivityLaunch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveActivityLaunch" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LiveActivityLaunch"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());
