-- AlterTable
ALTER TABLE "Entry" ADD COLUMN     "installmentId" TEXT;

-- CreateTable
CREATE TABLE "InstallmentPlan" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "count" INTEGER NOT NULL,
    "fromYear" INTEGER NOT NULL,
    "fromMonth" INTEGER NOT NULL,
    "dueDay" INTEGER,
    "columnName" TEXT NOT NULL,
    "fixed" BOOLEAN NOT NULL DEFAULT false,
    "matchKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "householdId" TEXT NOT NULL,

    CONSTRAINT "InstallmentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InstallmentPlan_householdId_idx" ON "InstallmentPlan"("householdId");

-- CreateIndex
CREATE INDEX "Entry_installmentId_idx" ON "Entry"("installmentId");

-- AddForeignKey
ALTER TABLE "Entry" ADD CONSTRAINT "Entry_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "InstallmentPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallmentPlan" ADD CONSTRAINT "InstallmentPlan_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Every installment entry gets its Rate. Copies of one Rate share name and
-- category (the locked Fixkosten column counts as one, whatever its name);
-- the Vorlage's copy wins, else the latest month's. Additive: entries keep
-- their own columns, the old build ignores the new one.
CREATE TEMP TABLE "_rate" AS
SELECT
  e."id" AS "entryId",
  'rate_' || md5(m."householdId" || '|' || lower(btrim(e."label")) || '|' ||
    CASE WHEN c."fixed" THEN '#fixed' ELSE lower(btrim(c."name")) END) AS "planId",
  m."householdId", m."isTemplate", m."year", m."month",
  e."label", e."amount", e."installmentCount", e."installmentFromYear", e."installmentFromMonth",
  e."dueDay", e."matchKey", c."name" AS "columnName", c."fixed"
FROM "Entry" e
JOIN "Month" m ON m."id" = e."monthId"
JOIN "ExpenseColumn" c ON c."id" = e."columnId"
WHERE e."section" = 'EXPENSE'
  AND e."installmentCount" IS NOT NULL
  AND e."installmentFromYear" IS NOT NULL
  AND e."installmentFromMonth" IS NOT NULL;

INSERT INTO "InstallmentPlan"
  ("id", "householdId", "label", "amount", "count", "fromYear", "fromMonth", "dueDay", "matchKey", "columnName", "fixed")
SELECT DISTINCT ON ("planId")
  "planId", "householdId", "label", "amount", "installmentCount", "installmentFromYear", "installmentFromMonth",
  "dueDay", "matchKey", "columnName", "fixed"
FROM "_rate"
ORDER BY "planId", "isTemplate" DESC, "year" DESC, "month" DESC, "entryId";

UPDATE "Entry" e
SET "installmentId" = p."id",
    "installmentCount" = p."count",
    "installmentFromYear" = p."fromYear",
    "installmentFromMonth" = p."fromMonth"
FROM "_rate" r
JOIN "InstallmentPlan" p ON p."id" = r."planId"
WHERE r."entryId" = e."id";

DROP TABLE "_rate";
