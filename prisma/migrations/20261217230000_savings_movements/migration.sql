-- Session S4: link plan reserves to savings accounts, date movements.
-- Additive only (expand): nothing is moved or deleted.
-- AlterTable
ALTER TABLE "Entry" ADD COLUMN     "savingsAccountId" TEXT;

-- AlterTable
ALTER TABLE "TagesgeldEntry" ADD COLUMN     "date" DATE,
ADD COLUMN     "fromBank" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sourceEntryId" TEXT;

-- CreateIndex
CREATE INDEX "Entry_savingsAccountId_idx" ON "Entry"("savingsAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "TagesgeldEntry_sourceEntryId_key" ON "TagesgeldEntry"("sourceEntryId");

-- AddForeignKey
ALTER TABLE "Entry" ADD CONSTRAINT "Entry_savingsAccountId_fkey" FOREIGN KEY ("savingsAccountId") REFERENCES "SavingsAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TagesgeldEntry" ADD CONSTRAINT "TagesgeldEntry_sourceEntryId_fkey" FOREIGN KEY ("sourceEntryId") REFERENCES "Entry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

