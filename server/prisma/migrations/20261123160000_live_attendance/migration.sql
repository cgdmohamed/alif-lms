-- Per-student live attendance for the 360 profiles.
CREATE TABLE IF NOT EXISTS "LiveAttendance" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    CONSTRAINT "LiveAttendance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LiveAttendance_sessionId_studentId_key"
    ON "LiveAttendance"("sessionId", "studentId");
CREATE INDEX IF NOT EXISTS "LiveAttendance_schoolId_studentId_joinedAt_idx"
    ON "LiveAttendance"("schoolId", "studentId", "joinedAt");
CREATE INDEX IF NOT EXISTS "LiveAttendance_sessionId_leftAt_idx"
    ON "LiveAttendance"("sessionId", "leftAt");

ALTER TABLE "LiveAttendance" ADD CONSTRAINT "LiveAttendance_schoolId_fkey"
    FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveAttendance" ADD CONSTRAINT "LiveAttendance_sessionId_fkey"
    FOREIGN KEY ("sessionId") REFERENCES "LiveSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LiveAttendance" ADD CONSTRAINT "LiveAttendance_studentId_fkey"
    FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "LiveAttendance" TO alif_app;

-- Same tenant isolation as the other school-owned tables.
ALTER TABLE "LiveAttendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LiveAttendance" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LiveAttendance"
  USING (app_is_platform() OR "schoolId" = app_current_school_id())
  WITH CHECK (app_is_platform() OR "schoolId" = app_current_school_id());
