-- LiveKit migration: rename transport-specific live fields and add device-scoped identities.

ALTER TABLE "LiveSession" RENAME COLUMN "agoraChannel" TO "roomName";
ALTER INDEX IF EXISTS "LiveSession_agoraChannel_key" RENAME TO "LiveSession_roomName_key";

ALTER TABLE "LiveAttendance" ADD COLUMN IF NOT EXISTS "identity" TEXT;
ALTER TABLE "LiveAttendance" ADD COLUMN IF NOT EXISTS "deviceId" TEXT;
CREATE INDEX IF NOT EXISTS "LiveAttendance_sessionId_identity_idx"
  ON "LiveAttendance"("sessionId", "identity");

-- Old Agora control states are not valid LiveKit Egress states.
DELETE FROM "LiveRecordingEvent" WHERE "eventKey" LIKE 'recording:control:%';
ALTER TABLE "LiveRecordingEvent" RENAME COLUMN "sid" TO "egressId";
ALTER TABLE "LiveRecordingEvent" RENAME COLUMN "channel" TO "roomName";
ALTER TABLE "LiveRecordingEvent" ADD COLUMN IF NOT EXISTS "status" TEXT;
CREATE INDEX IF NOT EXISTS "LiveRecordingEvent_egressId_status_idx"
  ON "LiveRecordingEvent"("egressId", "status");
