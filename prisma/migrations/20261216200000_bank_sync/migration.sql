-- Session 8: bank sync through Enable Banking.
-- Additive only: one new enum value and three new tables. No existing row is
-- changed, so the previous build keeps working against this schema (it never
-- reads BANK_SYNC rows, because only the new build writes them).

-- AlterEnum
ALTER TYPE "TransactionSource" ADD VALUE 'BANK_SYNC';

-- CreateTable
CREATE TABLE "BankCredential" (
    "id" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "privateKeySealed" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "BankCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankConnection" (
    "id" TEXT NOT NULL,
    "aspspName" TEXT NOT NULL,
    "aspspCountry" TEXT NOT NULL,
    "sessionIdSealed" TEXT NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "invalidSince" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "householdId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "BankConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankAccount" (
    "id" TEXT NOT NULL,
    "identificationHash" TEXT NOT NULL,
    "uidSealed" TEXT NOT NULL,
    "iban" TEXT,
    "name" TEXT,
    "currency" TEXT,
    "syncedThrough" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "connectionId" TEXT NOT NULL,

    CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BankCredential_userId_key" ON "BankCredential"("userId");

-- CreateIndex
CREATE INDEX "BankConnection_userId_idx" ON "BankConnection"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "BankConnection_householdId_userId_aspspName_aspspCountry_key" ON "BankConnection"("householdId", "userId", "aspspName", "aspspCountry");

-- CreateIndex
CREATE UNIQUE INDEX "BankAccount_connectionId_identificationHash_key" ON "BankAccount"("connectionId", "identificationHash");

-- AddForeignKey
ALTER TABLE "BankCredential" ADD CONSTRAINT "BankCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankConnection" ADD CONSTRAINT "BankConnection_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankConnection" ADD CONSTRAINT "BankConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "BankConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

