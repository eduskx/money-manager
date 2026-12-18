-- Split a transaction across categories (session B). Additive only.

-- AlterEnum
ALTER TYPE "TransactionSource" ADD VALUE 'SPLIT';

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "splitFromId" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_splitFromId_idx" ON "Transaction"("splitFromId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_splitFromId_fkey" FOREIGN KEY ("splitFromId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
