-- Own merchant names per household ("Rewe" instead of "REWE SAGT DANKE 4711").
-- Additive: one new table. Old builds ignore it.

-- CreateTable
CREATE TABLE "MerchantName" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "householdId" TEXT NOT NULL,

    CONSTRAINT "MerchantName_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MerchantName_householdId_key_key" ON "MerchantName"("householdId", "key");

-- AddForeignKey
ALTER TABLE "MerchantName" ADD CONSTRAINT "MerchantName_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
