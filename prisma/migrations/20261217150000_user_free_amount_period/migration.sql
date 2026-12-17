-- CreateEnum
CREATE TYPE "FreeAmountPeriod" AS ENUM ('DAY', 'WEEK');

-- AlterTable (additive: the old build ignores the column)
ALTER TABLE "User" ADD COLUMN "freeAmountPeriod" "FreeAmountPeriod" NOT NULL DEFAULT 'DAY';
