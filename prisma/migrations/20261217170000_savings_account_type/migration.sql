-- Savings account type + goal target. Additive: a new enum and two new
-- columns (one with a default, one nullable), so the old build keeps working.

-- CreateEnum
CREATE TYPE "SavingsAccountType" AS ENUM ('TAGESGELD', 'DEPOT', 'GOAL');

-- AlterTable
ALTER TABLE "SavingsAccount" ADD COLUMN     "targetAmount" DECIMAL(12,2),
ADD COLUMN     "type" "SavingsAccountType" NOT NULL DEFAULT 'TAGESGELD';
