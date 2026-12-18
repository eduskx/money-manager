-- Richtwert per week, automatic Richtwert and an emoji per category.
-- Additive only: old builds ignore the new columns.
ALTER TABLE "ExpenseColumn" ADD COLUMN "estimateWeekly" DECIMAL(12,2);
ALTER TABLE "ExpenseColumn" ADD COLUMN "estimateAuto" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ExpenseColumn" ADD COLUMN "emoji" TEXT;
