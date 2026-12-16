-- Session 9: PayPal reconciliation. Additive: one nullable column, its
-- unique index and a self-referencing foreign key. Old builds ignore it.

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "matchedToId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_matchedToId_key" ON "Transaction"("matchedToId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_matchedToId_fkey" FOREIGN KEY ("matchedToId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
