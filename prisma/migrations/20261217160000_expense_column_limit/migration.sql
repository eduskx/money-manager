-- AlterTable (additive: nullable, the old build ignores the column)
ALTER TABLE "ExpenseColumn" ADD COLUMN "budgetLimit" DECIMAL(12,2);
