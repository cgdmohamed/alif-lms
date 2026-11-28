-- PR-8: minimal contracts, audited renewals, and contract-linked licences.
-- All changes are additive; existing offers, invoices, instalments and licences
-- keep their rows and their history.
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'APPROVED', 'ACTIVE', 'EXPIRED', 'TERMINATED');

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'CONTRACT_RENEWED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'CONTRACT_EXPIRED';

CREATE TABLE "Contract" (
    "id" UUID NOT NULL,
    "schoolId" UUID NOT NULL,
    "offerId" UUID NOT NULL,
    "number" VARCHAR(64) NOT NULL,
    "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
    "serviceScope" TEXT,
    "deliveryMode" VARCHAR(30) NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "signedAt" TIMESTAMP(3),
    "attachmentDocumentId" UUID,
    "renewedFromId" UUID,
    "createdById" UUID,
    "activatedAt" TIMESTAMP(3),
    "terminatedAt" TIMESTAMP(3),
    "terminationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contract_pkey" PRIMARY KEY ("id")
);

-- Nullable licence attribution; old licence rows stay untouched.
ALTER TABLE "License" ADD COLUMN "contractId" UUID;

CREATE SEQUENCE IF NOT EXISTS contract_number_seq START 1;
GRANT USAGE, SELECT ON SEQUENCE contract_number_seq TO alif_app;

CREATE UNIQUE INDEX "Contract_number_key" ON "Contract"("number");
CREATE UNIQUE INDEX "Contract_offerId_key" ON "Contract"("offerId");
CREATE UNIQUE INDEX "Contract_renewedFromId_key" ON "Contract"("renewedFromId");
CREATE INDEX "Contract_schoolId_status_startDate_idx" ON "Contract"("schoolId", "status", "startDate");
CREATE INDEX "License_contractId_idx" ON "License"("contractId");

ALTER TABLE "Contract" ADD CONSTRAINT "Contract_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "SubscriptionOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_attachmentDocumentId_fkey" FOREIGN KEY ("attachmentDocumentId") REFERENCES "SchoolDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_renewedFromId_fkey" FOREIGN KEY ("renewedFromId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "License" ADD CONSTRAINT "License_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- School-owned agreement: tenant reads through withDb, privileged writes
-- through withSystem after the platform-owner route guard has passed.
GRANT SELECT, INSERT, UPDATE, DELETE ON "Contract" TO alif_app;

ALTER TABLE "Contract" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Contract" FORCE ROW LEVEL SECURITY;
CREATE POLICY contract_read ON "Contract"
  FOR SELECT USING (app_is_platform() OR "schoolId" = app_current_school_id());
CREATE POLICY contract_write ON "Contract"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
