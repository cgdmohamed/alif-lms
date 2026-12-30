-- Additive enum values for staff-recorded DRAFT and GIFT orders.
-- No columns, constraints or existing rows are changed.
ALTER TYPE "DirectOrderStatus" ADD VALUE IF NOT EXISTS 'DRAFT';
ALTER TYPE "DirectOrderKind" ADD VALUE IF NOT EXISTS 'GIFT';
ALTER TYPE "DirectPaymentMethod" ADD VALUE IF NOT EXISTS 'GIFT';
