-- PR-2: school lifecycle, contact details, private documents and append-only notes.
-- Values are appended so existing enum ordering never changes.
ALTER TYPE "SchoolStatus" ADD VALUE IF NOT EXISTS 'CLOSED';

ALTER TABLE "School" ADD COLUMN IF NOT EXISTS "contactName" TEXT;
ALTER TABLE "School" ADD COLUMN IF NOT EXISTS "contactPhone" TEXT;
ALTER TABLE "School" ADD COLUMN IF NOT EXISTS "contactEmail" TEXT;
ALTER TABLE "School" ADD COLUMN IF NOT EXISTS "primaryAdminMembershipId" UUID;

CREATE TABLE "SchoolDocument" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchoolDocument_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SchoolDocument_fileKey_key" ON "SchoolDocument"("fileKey");
CREATE INDEX "SchoolDocument_schoolId_createdAt_idx" ON "SchoolDocument"("schoolId", "createdAt");

ALTER TABLE "SchoolDocument" ADD CONSTRAINT "SchoolDocument_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SchoolInternalNote" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchoolInternalNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SchoolInternalNote_schoolId_createdAt_idx" ON "SchoolInternalNote"("schoolId", "createdAt");

ALTER TABLE "SchoolInternalNote" ADD CONSTRAINT "SchoolInternalNote_schoolId_fkey"
  FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SchoolInternalNote" ADD CONSTRAINT "SchoolInternalNote_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill the existing primary admin (oldest active school admin) before the FK.
UPDATE "School" s
SET "primaryAdminMembershipId" = (
  SELECT m."id" FROM "SchoolMembership" m
  WHERE m."schoolId" = s."id"
    AND m."role" = 'SCHOOL_ADMIN'
    AND m."status" = 'ACTIVE'
  ORDER BY m."createdAt" ASC
  LIMIT 1
);

ALTER TABLE "School" ADD CONSTRAINT "School_primaryAdminMembershipId_fkey"
  FOREIGN KEY ("primaryAdminMembershipId") REFERENCES "SchoolMembership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "SchoolDocument" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SchoolInternalNote" TO alif_app;

-- School-owned records: visible to the owner, that school's members, or platform;
-- writable only through system context after an application-level permission check.
ALTER TABLE "SchoolDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SchoolDocument" FORCE ROW LEVEL SECURITY;
CREATE POLICY school_document_read ON "SchoolDocument"
  FOR SELECT USING (
    app_is_platform()
    OR "schoolId" = app_current_school_id()
  );
CREATE POLICY school_document_write ON "SchoolDocument"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());

ALTER TABLE "SchoolInternalNote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SchoolInternalNote" FORCE ROW LEVEL SECURITY;
CREATE POLICY school_internal_note_read ON "SchoolInternalNote"
  FOR SELECT USING (
    app_is_platform()
    OR "schoolId" = app_current_school_id()
  );
CREATE POLICY school_internal_note_write ON "SchoolInternalNote"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
