-- Content-type separation, frozen live scoring, and one active launch per session.
-- All statements are additive; existing lessons, questions, attempts and grades stay intact.

ALTER TYPE "LessonKind" ADD VALUE 'ACTIVITY';

ALTER TABLE "Question"
  ADD COLUMN "activityKind" TEXT,
  ADD COLUMN "activityConfig" JSONB,
  ADD COLUMN "answerSpec" JSONB;

ALTER TABLE "LiveActivityLaunch"
  ADD COLUMN "maxScore" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "attemptLimit" INTEGER NOT NULL DEFAULT 1;

-- One open launch per session is already enforced by
-- LiveActivityLaunch_sessionId_open_key from 20261128020000_live_activities.
