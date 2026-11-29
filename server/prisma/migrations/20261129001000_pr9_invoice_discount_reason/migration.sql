-- PR-9 follow-up: keep the offer discount reason on the issued invoice as well,
-- so statements and PDFs remain self-contained even if the offer is later edited.
ALTER TABLE "Invoice"
  ADD COLUMN "discountReason" TEXT;
