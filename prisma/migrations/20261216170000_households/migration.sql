-- Households (session 3): months, the template and savings accounts move from
-- the user to a household. Every existing user gets a personal household and
-- becomes its OWNER; all their data moves there.
--
-- Expand step only (expand/contract), NOTHING is dropped or rewritten:
--   * "Month"."userId" and "SavingsAccount"."userId" stay and keep their values
--     (now nullable, without foreign key). The previous build reads by userId,
--     so a rollback to it still finds all pre-migration data.
--   * "User"."carryOver" stays; its value is copied to "Household"."carryOver".
--   * A trigger fills "householdId" for rows the previous build inserts (it
--     only knows userId). That covers the seconds between this migration and
--     the switch to the new build, and a rollback.
-- A later PR drops the legacy columns, the trigger and its function.
--
-- Deterministic ids ('hh_' / 'mb_' + user id) make the backfill verifiable
-- and idempotent; the app uses the same ids for personal households.

-- 1. New tables ---------------------------------------------------------------
CREATE TYPE "HouseholdRole" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');

CREATE TABLE "Household" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "carryOver" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Household_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "role" "HouseholdRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Membership_userId_householdId_key" ON "Membership"("userId", "householdId");
CREATE INDEX "Membership_householdId_idx" ON "Membership"("householdId");

ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 2. One personal household per existing user ---------------------------------
INSERT INTO "Household" ("id", "name", "carryOver", "createdAt")
SELECT 'hh_' || u."id", 'Persönlich', u."carryOver", u."createdAt"
FROM "User" u;

INSERT INTO "Membership" ("id", "role", "userId", "householdId", "createdAt")
SELECT 'mb_' || u."id", 'OWNER', u."id", 'hh_' || u."id", u."createdAt"
FROM "User" u;

-- 3. Months and savings accounts point to that household ----------------------
ALTER TABLE "Month" ADD COLUMN "householdId" TEXT;
ALTER TABLE "SavingsAccount" ADD COLUMN "householdId" TEXT;

UPDATE "Month" SET "householdId" = 'hh_' || "userId";
UPDATE "SavingsAccount" SET "householdId" = 'hh_' || "userId";

-- Fails (and rolls the whole migration back) if any row was left without a
-- household, so a half-done backfill can never go live.
ALTER TABLE "Month" ALTER COLUMN "householdId" SET NOT NULL;
ALTER TABLE "SavingsAccount" ALTER COLUMN "householdId" SET NOT NULL;

CREATE UNIQUE INDEX "Month_householdId_year_month_key" ON "Month"("householdId", "year", "month");
CREATE INDEX "SavingsAccount_householdId_idx" ON "SavingsAccount"("householdId");

ALTER TABLE "Month" ADD CONSTRAINT "Month_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SavingsAccount" ADD CONSTRAINT "SavingsAccount_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. Legacy userId columns: keep the values, loosen the constraints ------------
-- No foreign key any more: deleting one member must never cascade into the
-- months of a shared household. The old per-user unique index goes, because a
-- user may now own the same month in two households; the plain
-- "Month_userId_idx" stays.
ALTER TABLE "Month" DROP CONSTRAINT "Month_userId_fkey";
ALTER TABLE "SavingsAccount" DROP CONSTRAINT "SavingsAccount_userId_fkey";
DROP INDEX "Month_userId_year_month_key";
ALTER TABLE "Month" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "SavingsAccount" ALTER COLUMN "userId" DROP NOT NULL;

-- 5. Compatibility trigger for the previous build ------------------------------
CREATE FUNCTION "legacy_fill_household_id"() RETURNS trigger AS $$
DECLARE
    hid TEXT;
BEGIN
    IF NEW."householdId" IS NULL AND NEW."userId" IS NOT NULL THEN
        SELECT m."householdId" INTO hid
        FROM "Membership" m
        WHERE m."userId" = NEW."userId" AND m."role" = 'OWNER'
        ORDER BY m."createdAt", m."id"
        LIMIT 1;

        IF hid IS NULL THEN
            -- A user the previous build registered after this migration.
            hid := 'hh_' || NEW."userId";
            INSERT INTO "Household" ("id", "name", "carryOver")
            SELECT hid, 'Persönlich', u."carryOver" FROM "User" u WHERE u."id" = NEW."userId"
            ON CONFLICT ("id") DO NOTHING;
            INSERT INTO "Membership" ("id", "role", "userId", "householdId")
            VALUES ('mb_' || NEW."userId", 'OWNER', NEW."userId", hid)
            ON CONFLICT DO NOTHING;
        END IF;

        NEW."householdId" := hid;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER "Month_legacy_fill_household_id"
    BEFORE INSERT ON "Month"
    FOR EACH ROW EXECUTE FUNCTION "legacy_fill_household_id"();

CREATE TRIGGER "SavingsAccount_legacy_fill_household_id"
    BEFORE INSERT ON "SavingsAccount"
    FOR EACH ROW EXECUTE FUNCTION "legacy_fill_household_id"();
