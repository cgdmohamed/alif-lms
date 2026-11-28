-- PR-1: predefined platform roles, multi-role staff links, and deactivation marker.
-- Values are appended so existing enum ordering never changes.
ALTER TYPE "GlobalRole" ADD VALUE IF NOT EXISTS 'PLATFORM_OPERATIONS';
ALTER TYPE "GlobalRole" ADD VALUE IF NOT EXISTS 'PLATFORM_CONTENT_MANAGER';
ALTER TYPE "GlobalRole" ADD VALUE IF NOT EXISTS 'PLATFORM_FINANCE';

-- A deactivated member keeps a listable row after their role links are cleared.
ALTER TABLE "User" ADD COLUMN "staffDeactivatedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "UserRole" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "GlobalRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserRole_userId_role_key" ON "UserRole"("userId", "role");

-- CreateIndex
CREATE INDEX "UserRole_role_idx" ON "UserRole"("role");

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill the compatibility primary role into the source-of-truth link table.
INSERT INTO "UserRole" ("id", "userId", "role", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || "id"::text)::uuid,
       "id",
       "globalRole",
       CURRENT_TIMESTAMP
FROM "User"
WHERE "globalRole" <> 'NONE';

-- Role links mirror user_read/user_write: visible to the owner, the user's
-- school peers, or platform actors; writable only through system context.
ALTER TABLE "UserRole" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserRole" FORCE ROW LEVEL SECURITY;
CREATE POLICY user_role_read ON "UserRole"
  FOR SELECT USING (
    app_is_platform()
    OR "userId" = app_current_user_id()
    OR EXISTS (
      SELECT 1 FROM "SchoolMembership" m
      WHERE m."userId" = "UserRole"."userId"
        AND m."schoolId" = app_current_school_id()
    )
  );
CREATE POLICY user_role_write ON "UserRole"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
