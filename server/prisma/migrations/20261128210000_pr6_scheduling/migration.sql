-- Explicit duration replaces the hard-coded one-hour scheduling slot.
-- Existing sessions keep their historical 60-minute reservation.
ALTER TABLE "LiveSession" ADD COLUMN "durationMinutes" INTEGER NOT NULL DEFAULT 60;

ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_durationMinutes_check" CHECK ("durationMinutes" >= 5 AND "durationMinutes" <= 480);
