-- Automatic categorization: why a transaction was assigned without a rule.
-- Additive: a new enum and one nullable column. Old builds ignore it.

-- CreateEnum
CREATE TYPE "AutoReason" AS ENUM ('PLAN', 'MERCHANT_LIST', 'BEFORE_PLAN');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "autoReason" "AutoReason";
