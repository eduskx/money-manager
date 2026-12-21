-- Abos & Verträge choices (P6): hidden detected merchants and own subscriptions.
-- Additive: one enum, two new tables. Old builds ignore them.

-- CreateEnum
CREATE TYPE "SubscriptionCadence" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateTable
CREATE TABLE "HiddenSubscription" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "householdId" TEXT NOT NULL,

    CONSTRAINT "HiddenSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnSubscription" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "cadence" "SubscriptionCadence" NOT NULL DEFAULT 'MONTHLY',
    "anchorDate" DATE NOT NULL,
    "merchantKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "householdId" TEXT NOT NULL,

    CONSTRAINT "OwnSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HiddenSubscription_householdId_key_key" ON "HiddenSubscription"("householdId", "key");

-- CreateIndex
CREATE INDEX "OwnSubscription_householdId_idx" ON "OwnSubscription"("householdId");

-- AddForeignKey
ALTER TABLE "HiddenSubscription" ADD CONSTRAINT "HiddenSubscription_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnSubscription" ADD CONSTRAINT "OwnSubscription_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

