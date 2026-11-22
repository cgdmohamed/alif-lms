-- AlterTable
ALTER TABLE "License" ADD COLUMN     "periodMonths" INTEGER NOT NULL DEFAULT 1;

-- Sequential, human-readable invoice numbers.
CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1;
GRANT USAGE, SELECT ON SEQUENCE invoice_number_seq TO alif_app;
