-- Optional Claude categorization: merchants already asked, per household.
-- Additive: one new table. Old builds ignore it.

-- CreateTable
CREATE TABLE "MerchantGuess" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "columnName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "householdId" TEXT NOT NULL,

    CONSTRAINT "MerchantGuess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MerchantGuess_householdId_key_key" ON "MerchantGuess"("householdId", "key");

-- AddForeignKey
ALTER TABLE "MerchantGuess" ADD CONSTRAINT "MerchantGuess_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

