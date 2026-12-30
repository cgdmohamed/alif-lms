-- Staff-created customer accounts hold a random password until the buyer sets one.
ALTER TABLE "DirectCustomer" ADD COLUMN "needsSetup" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: invited accounts that never activated or reset their password.
UPDATE "DirectCustomer" AS c SET "needsSetup" = true
WHERE EXISTS (
    SELECT 1 FROM "CustomerEmailToken" t
    WHERE t."customerId" = c."id" AND t."purpose" = 'SET_PASSWORD'
  )
  AND NOT EXISTS (
    SELECT 1 FROM "AuditLog" a
    WHERE a."targetId" = c."id"::text AND a."action" IN ('CUSTOMER_ACTIVATED', 'CUSTOMER_PASSWORD_RESET')
  );