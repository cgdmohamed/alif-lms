-- TEXT lessons, recorded-session links and downloadable lesson attachments.
ALTER TYPE "LessonType" ADD VALUE IF NOT EXISTS 'TEXT';

ALTER TABLE "Lesson" ADD COLUMN IF NOT EXISTS "liveSessionId" UUID;

CREATE INDEX IF NOT EXISTS "Lesson_liveSessionId_idx" ON "Lesson"("liveSessionId");

ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_liveSessionId_fkey"
  FOREIGN KEY ("liveSessionId") REFERENCES "LiveSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "LessonAttachment" (
    "id" UUID NOT NULL,
    "lessonId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LessonAttachment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LessonAttachment_fileKey_key" ON "LessonAttachment"("fileKey");
CREATE INDEX "LessonAttachment_lessonId_createdAt_idx" ON "LessonAttachment"("lessonId", "createdAt");

ALTER TABLE "LessonAttachment" ADD CONSTRAINT "LessonAttachment_lessonId_fkey"
  FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "LessonAttachment" TO alif_app;

-- Attachments are platform-authored library content: any signed-in user may
-- read them once the course-level license gate passes; only the platform writes.
ALTER TABLE "LessonAttachment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LessonAttachment" FORCE ROW LEVEL SECURITY;
CREATE POLICY library_read ON "LessonAttachment"
  FOR SELECT USING (app_is_platform() OR app_current_user_id() IS NOT NULL);
CREATE POLICY library_write ON "LessonAttachment"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
