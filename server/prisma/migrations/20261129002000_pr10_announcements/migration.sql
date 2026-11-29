-- PR-10: canonical announcements plus per-recipient notification receipts.
-- The delivery log is intentionally the Notification table itself; no second
-- fanout/status table is introduced.

-- CreateEnum
CREATE TYPE "AnnouncementAudience" AS ENUM ('PLATFORM_ALL', 'PLATFORM_ROLE', 'SCHOOL_ALL', 'SCHOOL_ROLE', 'CLASS_GROUP', 'COURSE_RUN');
CREATE TYPE "AnnouncementStatus" AS ENUM ('SCHEDULED', 'SENDING', 'SENT', 'CANCELLED');

-- CreateTable
CREATE TABLE "Announcement" (
    "id" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "authorName" VARCHAR(150) NOT NULL,
    "schoolId" UUID,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "audience" "AnnouncementAudience" NOT NULL,
    "platformRole" "GlobalRole",
    "schoolRole" "MembershipRole",
    "classGroupId" UUID,
    "courseRunId" UUID,
    "audienceLabel" VARCHAR(200) NOT NULL,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduledAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- AlterTable: receipts carry the canonical announcement id.
ALTER TABLE "Notification" ADD COLUMN "announcementId" UUID;

-- CreateIndex
CREATE INDEX "Announcement_schoolId_createdAt_idx" ON "Announcement"("schoolId", "createdAt");
CREATE INDEX "Announcement_status_scheduledAt_idx" ON "Announcement"("status", "scheduledAt");
CREATE INDEX "Announcement_authorId_createdAt_idx" ON "Announcement"("authorId", "createdAt");
CREATE INDEX "Notification_announcementId_idx" ON "Notification"("announcementId");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant isolation: platform staff see all announcements; a school sees its own.
-- Writes are platform-owned or that school's admin (the route guard applies the
-- same rule before any transaction starts).
ALTER TABLE "Announcement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Announcement" FORCE ROW LEVEL SECURITY;
CREATE POLICY announcement_tenant_read ON "Announcement"
  FOR SELECT USING (app_is_platform() OR "schoolId" = app_current_school_id());
CREATE POLICY announcement_tenant_write ON "Announcement"
  FOR ALL USING (
    app_is_platform()
    OR ("schoolId" = app_current_school_id() AND app_current_school_role() = 'SCHOOL_ADMIN')
  )
  WITH CHECK (
    app_is_platform()
    OR ("schoolId" = app_current_school_id() AND app_current_school_role() = 'SCHOOL_ADMIN')
  );
