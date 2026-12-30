CREATE TABLE "MarketingInquiry" (
  "id" UUID NOT NULL,
  "audience" VARCHAR(20) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "phone" VARCHAR(40),
  "organization" VARCHAR(160),
  "message" VARCHAR(3000) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'NEW',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MarketingInquiry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MarketingInquiry_createdAt_idx" ON "MarketingInquiry"("createdAt");
CREATE INDEX "MarketingInquiry_status_createdAt_idx" ON "MarketingInquiry"("status", "createdAt");
