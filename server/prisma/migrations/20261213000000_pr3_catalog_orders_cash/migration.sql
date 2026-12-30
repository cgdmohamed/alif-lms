-- Unified platform PR-3: individuals commerce — course storefront pricing,
-- cash orders with per-seat provisioning rows. All changes are additive;
-- financial rows use RESTRICT so nothing can cascade money away.

CREATE TYPE "DirectPaymentMethod" AS ENUM ('CASH');
CREATE TYPE "DirectOrderKind" AS ENUM ('PURCHASE', 'RENEWAL');
CREATE TYPE "DirectOrderStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'CANCELLED', 'REFUNDED', 'REVOKED');

ALTER TABLE "Course" ADD COLUMN "directPurchaseEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Course" ADD COLUMN "directPriceHalalas" INTEGER;
ALTER TABLE "Course" ADD COLUMN "directPeriodMonths" INTEGER;

-- Human-readable sequential references (same pattern as contract_number_seq).
CREATE SEQUENCE IF NOT EXISTS direct_order_number_seq START 1;
GRANT USAGE, SELECT ON SEQUENCE direct_order_number_seq TO alif_app;
CREATE SEQUENCE IF NOT EXISTS direct_invoice_number_seq START 1;
GRANT USAGE, SELECT ON SEQUENCE direct_invoice_number_seq TO alif_app;

CREATE TABLE "DirectOrder" (
    "id" UUID NOT NULL,
    "number" VARCHAR(64) NOT NULL,
    "customerId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "kind" "DirectOrderKind" NOT NULL DEFAULT 'PURCHASE',
    "quantity" INTEGER NOT NULL,
    "unitPriceHalalas" INTEGER NOT NULL,
    "vatBasisPoints" INTEGER NOT NULL DEFAULT 1500,
    "vatAmountHalalas" INTEGER NOT NULL,
    "totalHalalas" INTEGER NOT NULL,
    "periodMonths" INTEGER NOT NULL,
    "paymentMethod" "DirectPaymentMethod" NOT NULL DEFAULT 'CASH',
    "status" "DirectOrderStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paymentNote" VARCHAR(500),
    "receiptRef" VARCHAR(120),
    "paymentConfirmedById" UUID,
    "invoiceNumber" VARCHAR(64),
    "refundedAt" TIMESTAMP(3),
    "refundAmountHalalas" INTEGER,
    "refundReason" VARCHAR(500),
    "paidAt" TIMESTAMP(3),
    "provisionedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DirectOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DirectOrder_number_key" ON "DirectOrder"("number");
CREATE UNIQUE INDEX "DirectOrder_invoiceNumber_key" ON "DirectOrder"("invoiceNumber");
CREATE INDEX "DirectOrder_customerId_createdAt_idx" ON "DirectOrder"("customerId", "createdAt");
CREATE INDEX "DirectOrder_status_createdAt_idx" ON "DirectOrder"("status", "createdAt");
CREATE INDEX "DirectOrder_courseId_idx" ON "DirectOrder"("courseId");
CREATE INDEX "DirectOrder_createdAt_idx" ON "DirectOrder"("createdAt");

CREATE TABLE "DirectOrderSeat" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "learnerProfileId" UUID NOT NULL,
    "entitlementId" UUID,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DirectOrderSeat_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DirectOrderSeat_entitlementId_key" ON "DirectOrderSeat"("entitlementId");
CREATE INDEX "DirectOrderSeat_orderId_idx" ON "DirectOrderSeat"("orderId");
CREATE INDEX "DirectOrderSeat_accessExpiresAt_idx" ON "DirectOrderSeat"("accessExpiresAt");

ALTER TABLE "DirectOrder" ADD CONSTRAINT "DirectOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "DirectCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DirectOrder" ADD CONSTRAINT "DirectOrder_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DirectOrderSeat" ADD CONSTRAINT "DirectOrderSeat_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "DirectOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DirectOrderSeat" ADD CONSTRAINT "DirectOrderSeat_learnerProfileId_fkey" FOREIGN KEY ("learnerProfileId") REFERENCES "LearnerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DirectOrderSeat" ADD CONSTRAINT "DirectOrderSeat_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "CourseEntitlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DirectOrder" ADD CONSTRAINT "DirectOrder_paymentConfirmedById_fkey" FOREIGN KEY ("paymentConfirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Commerce rows are platform-context only (services run withSystem, owner
-- filtering in code); FORCE RLS keeps any school-scoped session out.
GRANT SELECT, INSERT, UPDATE, DELETE ON "DirectOrder" TO alif_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "DirectOrderSeat" TO alif_app;
ALTER TABLE "DirectOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DirectOrder" FORCE ROW LEVEL SECURITY;
CREATE POLICY direct_order_platform ON "DirectOrder"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
ALTER TABLE "DirectOrderSeat" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DirectOrderSeat" FORCE ROW LEVEL SECURITY;
CREATE POLICY direct_order_seat_platform ON "DirectOrderSeat"
  FOR ALL USING (app_is_platform()) WITH CHECK (app_is_platform());
