-- Additive: the Richtwert of a category is kept while it is on "Feste Beträge".
ALTER TABLE "ExpenseColumn" ADD COLUMN "parkedLimit" DECIMAL(12,2),
ADD COLUMN "parkedWeekly" DECIMAL(12,2),
ADD COLUMN "parkedAuto" BOOLEAN NOT NULL DEFAULT false;
