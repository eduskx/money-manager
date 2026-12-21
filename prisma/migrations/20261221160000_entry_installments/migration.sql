-- P7 installments (Raten): additive, nullable, no data change.
ALTER TABLE "Entry" ADD COLUMN "installmentCount" INTEGER,
ADD COLUMN "installmentFromYear" INTEGER,
ADD COLUMN "installmentFromMonth" INTEGER;
