-- A customer's own request to delete the account; staff act on it manually.
ALTER TABLE "DirectCustomer" ADD COLUMN "deletionRequestedAt" TIMESTAMP(3);

-- The address an email-change link confirms.
ALTER TABLE "CustomerEmailToken" ADD COLUMN "newEmail" TEXT;
