-- Start point of a household's budget (additive, all nullable).
ALTER TABLE "Household" ADD COLUMN "startYear" INTEGER,
ADD COLUMN "startMonth" INTEGER,
ADD COLUMN "openingBalance" DECIMAL(12,2);
