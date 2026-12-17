-- Session A: plan entries know whether they are paid. All additive.

-- AlterTable
ALTER TABLE "CategoryRule" ADD COLUMN     "monthOffset" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Entry" ADD COLUMN     "dueDay" INTEGER,
ADD COLUMN     "matchKey" TEXT;

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "entryId" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_entryId_idx" ON "Transaction"("entryId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "Entry"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A due day is a day of the month.
ALTER TABLE "Entry" ADD CONSTRAINT "Entry_dueDay_check" CHECK ("dueDay" IS NULL OR ("dueDay" BETWEEN 1 AND 31));
