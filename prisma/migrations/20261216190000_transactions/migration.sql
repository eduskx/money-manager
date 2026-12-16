-- Session 7: transactions ("Umsätze") and categorization rules.
-- Additive only: two new tables and two new enums. No existing table or
-- row is changed, so the previous build keeps working against this schema.

-- CreateEnum
CREATE TYPE "TransactionSource" AS ENUM ('MANUAL', 'DKB_GIRO', 'DKB_CARD', 'PAYPAL');

-- CreateEnum
CREATE TYPE "TransactionKind" AS ENUM ('PAYMENT', 'TRANSFER', 'CURRENCY_CONVERSION');

-- CreateTable
CREATE TABLE "Transaction" (
    "id" TEXT NOT NULL,
    "source" "TransactionSource" NOT NULL,
    "kind" "TransactionKind" NOT NULL DEFAULT 'PAYMENT',
    "externalId" TEXT NOT NULL,
    "account" TEXT,
    "bookingDate" DATE NOT NULL,
    "valueDate" DATE,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "counterparty" TEXT,
    "counterpartyIban" TEXT,
    "purpose" TEXT,
    "bookingText" TEXT,
    "ignored" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "householdId" TEXT NOT NULL,
    "monthId" TEXT,
    "section" "Section",
    "columnId" TEXT,
    "ruleId" TEXT,
    "createdById" TEXT,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryRule" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "ignore" BOOLEAN NOT NULL DEFAULT false,
    "section" "Section",
    "columnName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "householdId" TEXT NOT NULL,

    CONSTRAINT "CategoryRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Transaction_householdId_bookingDate_idx" ON "Transaction"("householdId", "bookingDate");

-- CreateIndex
CREATE INDEX "Transaction_monthId_idx" ON "Transaction"("monthId");

-- CreateIndex
CREATE INDEX "Transaction_columnId_idx" ON "Transaction"("columnId");

-- CreateIndex
CREATE INDEX "Transaction_ruleId_idx" ON "Transaction"("ruleId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_householdId_externalId_key" ON "Transaction"("householdId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryRule_householdId_key_key" ON "CategoryRule"("householdId", "key");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_monthId_fkey" FOREIGN KEY ("monthId") REFERENCES "Month"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_columnId_fkey" FOREIGN KEY ("columnId") REFERENCES "ExpenseColumn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "CategoryRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoryRule" ADD CONSTRAINT "CategoryRule_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

