-- Staff deactivation clears role links; keep an explicit marker so deactivated
-- instructors remain distinguishable from other deactivated staff accounts.
ALTER TABLE "User" ADD COLUMN "instructorDeactivatedAt" TIMESTAMP(3);

-- Backfill from the existing deactivation audit evidence.
UPDATE "User" AS u
SET "instructorDeactivatedAt" = latest."createdAt"
FROM (
  SELECT DISTINCT ON ("targetId") "targetId", "createdAt"
  FROM "AuditLog"
  WHERE "action" = 'STAFF_ROLES_CHANGED'
    AND "targetType" = 'User'
    AND COALESCE("metadata"->>'deactivated', 'false') = 'true'
    AND COALESCE("metadata"->'from', '[]'::jsonb) @> '["PLATFORM_INSTRUCTOR"]'::jsonb
  ORDER BY "targetId", "createdAt" DESC
) AS latest
WHERE u."id"::text = latest."targetId"
  AND u."staffDeactivatedAt" IS NOT NULL;
