-- Live sessions: per-session delivery-mode exception.
ALTER TABLE "LiveSession" ADD COLUMN IF NOT EXISTS "deliveryException" BOOLEAN NOT NULL DEFAULT false;

-- Idempotency ledger for Agora Cloud Recording callbacks.
CREATE TABLE IF NOT EXISTS "LiveRecordingEvent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "eventKey" TEXT NOT NULL,
    "sid" TEXT,
    "channel" TEXT,
    "eventType" TEXT,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LiveRecordingEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LiveRecordingEvent_eventKey_key" ON "LiveRecordingEvent"("eventKey");

GRANT SELECT, INSERT, UPDATE, DELETE ON "LiveRecordingEvent" TO alif_app;

-- Defense in depth: a member of a school explicitly listed on a session may
-- read it even though the session row belongs to another school.
DROP POLICY IF EXISTS live_shared_read ON "LiveSession";
CREATE POLICY live_shared_read ON "LiveSession" FOR SELECT
  USING ("visibleSchoolIds" ? app_current_school_id()::text);
