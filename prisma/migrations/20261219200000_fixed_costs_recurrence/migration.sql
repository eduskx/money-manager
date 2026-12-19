-- Additive: recurrence of plan entries and the locked Fixkosten category.
ALTER TABLE "Entry" ADD COLUMN "repeatMonths" INTEGER;
ALTER TABLE "Entry" ADD COLUMN "dueMonth" INTEGER;
ALTER TABLE "ExpenseColumn" ADD COLUMN "fixed" BOOLEAN NOT NULL DEFAULT false;

-- Existing "Fixkosten" categories without a Richtwert become the locked one.
UPDATE "ExpenseColumn" SET "fixed" = true
WHERE lower(btrim("name")) = 'fixkosten' AND "budgetLimit" IS NULL;
