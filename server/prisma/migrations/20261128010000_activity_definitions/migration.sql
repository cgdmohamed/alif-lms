-- Reusable activity definitions live on Lesson. The answer spec stays private
-- and is only read by server-side grading and authorized authoring endpoints.
ALTER TABLE "Lesson" ADD COLUMN     "activityKind" TEXT,
ADD COLUMN     "activityConfig" JSONB,
ADD COLUMN     "answerSpec" JSONB;
