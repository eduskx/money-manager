-- Bank account roles (additive): what a linked bank account is for.
ALTER TYPE "AutoReason" ADD VALUE 'OWN_ACCOUNT';
ALTER TYPE "AutoReason" ADD VALUE 'TRANSFER';

CREATE TYPE "BankAccountRole" AS ENUM ('BUDGET', 'SAVINGS', 'UNUSED');

ALTER TABLE "BankAccount"
  ADD COLUMN "role" "BankAccountRole" NOT NULL DEFAULT 'BUDGET',
  ADD COLUMN "cashAccountType" TEXT,
  ADD COLUMN "balance" DECIMAL(12,2),
  ADD COLUMN "balanceAt" TIMESTAMP(3),
  ADD COLUMN "savingsAccountId" TEXT;

ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_savingsAccountId_fkey"
  FOREIGN KEY ("savingsAccountId") REFERENCES "SavingsAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "BankAccount_savingsAccountId_idx" ON "BankAccount"("savingsAccountId");
