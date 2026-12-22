-- AlterTable (additive)
ALTER TABLE "Household" ADD COLUMN "autoMonthUntil" INTEGER;
ALTER TABLE "Month" ADD COLUMN "autoFilled" BOOLEAN NOT NULL DEFAULT false;
