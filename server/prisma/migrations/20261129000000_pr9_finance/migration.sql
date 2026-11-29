-- PR-9: finance evidence, discounts, invoice voiding and installment due dates.
-- Additive only: every new column is nullable or defaulted, and history rows stay untouched.

ALTER TABLE "SubscriptionOffer"
  ADD COLUMN "discountHalalas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discountBasisPoints" INTEGER,
  ADD COLUMN "discountReason" TEXT;

ALTER TABLE "Invoice"
  ADD COLUMN "discountHalalas" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discountBasisPoints" INTEGER,
  ADD COLUMN "voidedAt" TIMESTAMP(3),
  ADD COLUMN "voidedById" UUID,
  ADD COLUMN "voidReason" TEXT;

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_voidedById_fkey"
  FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TYPE "PaymentApprovalStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'REJECTED');

ALTER TABLE "Installment"
  ADD COLUMN "dueAt" TIMESTAMP(3),
  ADD COLUMN "evidenceDocumentId" UUID,
  ADD COLUMN "approvalStatus" "PaymentApprovalStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "approvedById" UUID,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "rejectionReason" TEXT;

ALTER TABLE "Installment"
  ADD CONSTRAINT "Installment_evidenceDocumentId_fkey"
  FOREIGN KEY ("evidenceDocumentId") REFERENCES "SchoolDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Installment_approvedById_fkey"
  FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Installment_schoolId_dueAt_idx" ON "Installment"("schoolId", "dueAt");
CREATE INDEX "Installment_schoolId_approvalStatus_idx" ON "Installment"("schoolId", "approvalStatus");
