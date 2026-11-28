-- PR-7: PRE/POST assessment phase on lessons. Additive and nullable, so every
-- existing lesson keeps its current behaviour and no snapshots are rewritten.
CREATE TYPE "AssessmentPhase" AS ENUM ('PRE', 'POST');

ALTER TABLE "Lesson" ADD COLUMN "assessmentPhase" "AssessmentPhase";
