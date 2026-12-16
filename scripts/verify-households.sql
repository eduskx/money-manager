-- Read-only checks for the households migration (20261216170000_households).
-- Run against any database after `prisma migrate deploy`; every row must say
-- ok = true. Safe on production: it only SELECTs.
--
--   psql "$DIRECT_URL" -f scripts/verify-households.sql

SELECT 'every user has an OWNER membership' AS check,
       count(*) = 0 AS ok, count(*) AS offending
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "Membership" m WHERE m."userId" = u."id" AND m."role" = 'OWNER'
)
UNION ALL
SELECT 'every household has at least one member',
       count(*) = 0, count(*)
FROM "Household" h
WHERE NOT EXISTS (SELECT 1 FROM "Membership" m WHERE m."householdId" = h."id")
UNION ALL
SELECT 'legacy months sit in their creator''s household',
       count(*) = 0, count(*)
FROM "Month" mo
WHERE mo."userId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Membership" m
    WHERE m."householdId" = mo."householdId" AND m."userId" = mo."userId"
  )
UNION ALL
SELECT 'legacy savings accounts sit in their creator''s household',
       count(*) = 0, count(*)
FROM "SavingsAccount" a
WHERE a."userId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Membership" m
    WHERE m."householdId" = a."householdId" AND m."userId" = a."userId"
  )
UNION ALL
SELECT 'at most one template per household',
       count(*) = 0, count(*)
FROM (
  SELECT "householdId" FROM "Month" WHERE "isTemplate"
  GROUP BY "householdId" HAVING count(*) > 1
) t;
