ALTER TABLE "User" ADD COLUMN "deletionRequestedAt" TIMESTAMP(3), ADD COLUMN "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "DirectCustomer" ADD COLUMN "anonymisedAt" TIMESTAMP(3);
ALTER TABLE "DirectOrder" ADD COLUMN "billingName" TEXT;

-- Earlier requests were made when nothing was deleted automatically, so their period starts now.
UPDATE "DirectCustomer" SET "deletionRequestedAt" = CURRENT_TIMESTAMP WHERE "deletionRequestedAt" IS NOT NULL;
