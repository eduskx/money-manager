-- The month plan of a weekly Richtwert is now weekly x number of weeks (4 or
-- 5; a week belongs to the month of its Thursday) instead of weekly x days / 7.
-- Recomputes that derived value for the running and later months. Past months
-- are history and keep their plan; the Standardplan (average weeks) does not
-- change. Typed amounts are untouched.
UPDATE "ExpenseColumn" c
SET "budgetLimit" = ROUND(c."estimateWeekly" * w.weeks, 2)
FROM (
  SELECT m.id, COUNT(*) AS weeks
  FROM "Month" m
  CROSS JOIN LATERAL generate_series(
    make_date(m.year, m.month, 1)::timestamp,
    make_date(m.year, m.month, 1)::timestamp + INTERVAL '1 month' - INTERVAL '1 day',
    INTERVAL '1 day'
  ) AS d(day)
  WHERE NOT m."isTemplate"
    AND m.year IS NOT NULL
    AND m.month IS NOT NULL
    AND make_date(m.year, m.month, 1) >= date_trunc('month', now() AT TIME ZONE 'Europe/Berlin')
    AND EXTRACT(ISODOW FROM d.day) = 4
  GROUP BY m.id
) w
WHERE c."monthId" = w.id
  AND c."estimateWeekly" IS NOT NULL
  AND c."budgetLimit" IS NOT NULL;
