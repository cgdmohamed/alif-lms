-- Instructor context lives on the existing User row; no profile table is added.
ALTER TABLE "User" ADD COLUMN "instructorSpecializations" TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE "User" ADD COLUMN "instructorAvailability" JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "User" ADD COLUMN "instructorBlackoutDates" TEXT[] NOT NULL DEFAULT '{}';
