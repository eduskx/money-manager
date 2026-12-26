import { Section } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

// computeChain is pure, but month.ts also exports DB helpers. Mock the client
// so importing the module never needs a database connection.
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { columnPlan, computeChain, computeTotals, isClosedMonth, isMonthAfter, maxSelectableMonth, monthKey } from "./month";

const { INCOME, EXPENSE, RUECKLAGE } = Section;

type Entry = { section: Section; amount: number };

function month(year: number, m: number, entries: Entry[]) {
  return { year, month: m, entries };
}

/** A month with one entry per section, so the totals are easy to read. */
function simpleMonth(
  year: number,
  m: number,
  income: number,
  ausgaben = 0,
  ruecklagen = 0,
) {
  return month(year, m, [
    { section: INCOME, amount: income },
    { section: EXPENSE, amount: ausgaben },
    { section: RUECKLAGE, amount: ruecklagen },
  ]);
}

describe("computeTotals", () => {
  it("sums each section and computes the remainder", () => {
    expect(
      computeTotals([
        { section: INCOME, amount: 2000 },
        { section: INCOME, amount: 500 },
        { section: EXPENSE, amount: 800 },
        { section: EXPENSE, amount: 200 },
        { section: RUECKLAGE, amount: 300 },
      ]),
    ).toEqual({ income: 2500, ausgaben: 1000, ruecklagen: 300, restbetrag: 1200 });
  });

  it("returns zeros for an empty month", () => {
    expect(computeTotals([])).toEqual({
      income: 0,
      ausgaben: 0,
      ruecklagen: 0,
      restbetrag: 0,
    });
  });
});

describe("budget limits", () => {
  const entries = [
    { section: INCOME, amount: 2000 },
    { section: EXPENSE, amount: 320, columnId: "essen" },
    { section: EXPENSE, amount: 60, columnId: "essen" },
    { section: EXPENSE, amount: 900, columnId: "fix" },
  ];

  it("counts a column's limit instead of the sum of its entries", () => {
    const totals = computeTotals(entries, new Map([["essen", 400]]));
    expect(totals.ausgaben).toBe(1300);
    expect(totals.restbetrag).toBe(700);
  });

  it("counts a limit of a column without entries", () => {
    expect(computeTotals(entries, new Map([["luxus", 150]])).ausgaben).toBe(1430);
  });

  it("uses the limit as the column plan, else the entry sum", () => {
    expect(columnPlan({ budgetLimit: 400, entries: [{ amount: 320 }] })).toBe(400);
    expect(columnPlan({ budgetLimit: 0, entries: [{ amount: 320 }] })).toBe(0);
    expect(columnPlan({ budgetLimit: null, entries: [{ amount: 320 }, { amount: 60 }] })).toBe(380);
  });

  it("carries the remainder with limits into the next month", () => {
    const chain = computeChain([
      { year: 2026, month: 11, entries, limits: new Map([["essen", 400]]) },
      { year: 2026, month: 12, entries: [] },
    ]);
    expect(chain.get(monthKey(2026, 12))?.carry).toBe(700);
  });
});

describe("computeChain", () => {
  it("returns an empty map for no months", () => {
    expect(computeChain([]).size).toBe(0);
  });

  it("gives the first month no carry-over", () => {
    const chain = computeChain([simpleMonth(2026, 1, 2000, 1500, 100)]);

    expect(chain.get(monthKey(2026, 1))).toEqual({
      income: 2000,
      ausgaben: 1500,
      ruecklagen: 100,
      restbetrag: 400,
      carry: 0,
      hasPrev: false,
      carryFrom: null,
      carryIsActual: false,
      carryIsToday: false,
      carryIsOpening: false,
      beforeStart: false,
      carryComputed: null,
    });
  });

  it("uses a carry set by hand and keeps the computed one for the correction", () => {
    const chain = computeChain([
      simpleMonth(2026, 7, 2000, 1500),
      { ...simpleMonth(2026, 8, 2000, 1500), carryOverride: 487.6 },
      simpleMonth(2026, 9, 2000, 1500),
    ]);
    expect(chain.get(monthKey(2026, 8))).toMatchObject({ carry: 487.6, carryComputed: 500 });
    // The next month chains on from the corrected carry.
    expect(chain.get(monthKey(2026, 9))?.carry).toBeCloseTo(987.6, 2);
    expect(chain.get(monthKey(2026, 9))?.carryComputed).toBeNull();
  });

  it("ignores a carry set by hand without a previous month or with carry-over off", () => {
    const first = computeChain([{ ...simpleMonth(2026, 7, 2000, 1500), carryOverride: 100 }]);
    expect(first.get(monthKey(2026, 7))).toMatchObject({ carry: 0, carryComputed: null });
    const off = computeChain(
      [simpleMonth(2026, 7, 2000, 1500), { ...simpleMonth(2026, 8, 2000, 1500), carryOverride: 100 }],
      false,
    );
    expect(off.get(monthKey(2026, 8))).toMatchObject({ carry: 0, carryComputed: null });
  });

  it("starts clean at the start point, earlier months and the opening balance do not count", () => {
    const months = [
      simpleMonth(2026, 9, 2000, 1000),
      simpleMonth(2026, 10, 2000, 1000),
      simpleMonth(2026, 11, 2000, 1800),
      simpleMonth(2026, 12, 2000, 1900),
    ];
    const chain = computeChain(months, true, { year: 2026, month: 11, opening: 412.3 });
    // History still chains among itself.
    expect(chain.get(monthKey(2026, 10))).toMatchObject({ carry: 1000, beforeStart: true });
    // October's 2000 € do not reach November.
    expect(chain.get(monthKey(2026, 11))).toMatchObject({
      carry: 0,
      hasPrev: false,
      carryFrom: null,
      carryIsOpening: true,
      beforeStart: false,
    });
    expect(chain.get(monthKey(2026, 11))?.restbetrag).toBeCloseTo(200);
    expect(chain.get(monthKey(2026, 12))?.carry).toBeCloseTo(200);
    expect(chain.get(monthKey(2026, 12))?.carryIsOpening).toBe(false);
  });

  it("opens the first month after a start point that has no month yet", () => {
    const chain = computeChain(
      [simpleMonth(2026, 10, 2000, 1000), simpleMonth(2026, 12, 2000, 1900)],
      true,
      { year: 2026, month: 11, opening: 50 },
    );
    expect(chain.get(monthKey(2026, 12))).toMatchObject({ carry: 0, carryIsOpening: true });
  });

  it("passes on what really happened in a closed month with bank data", () => {
    const jan = { ...simpleMonth(2026, 1, 2000, 1500, 100), actuals: { income: 2050, expenses: 1700, ruecklagen: 100 } };
    const chain = computeChain([jan, simpleMonth(2026, 2, 2000, 1800), simpleMonth(2026, 3, 2000, 1800)]);
    // January's own rest stays the plan; February gets the real 250.
    expect(chain.get(monthKey(2026, 1))).toMatchObject({ restbetrag: 400 });
    expect(chain.get(monthKey(2026, 2))).toMatchObject({ carry: 250, income: 2250, restbetrag: 450, carryIsActual: true });
    // February has no actuals: March gets its plan rest.
    expect(chain.get(monthKey(2026, 3))).toMatchObject({ carry: 450, carryIsActual: false });
  });

  it("passes on what is really left of the running month, a carry set by hand still wins", () => {
    // The plan has no income: its rest would be −1900.
    const dec = { ...simpleMonth(2026, 12, 0, 2000), left: (carry: number) => carry + 500 };
    const nov = simpleMonth(2026, 11, 100);
    const next = simpleMonth(2027, 1, 2000);
    expect(computeChain([nov, dec, next]).get(monthKey(2027, 1))).toMatchObject({ carry: 600, carryIsToday: true });
    expect(computeChain([nov, dec, { ...next, carryOverride: 70 }]).get(monthKey(2027, 1))).toMatchObject({
      carry: 70,
      carryComputed: 600,
    });
  });

  it("isClosedMonth uses Berlin time", () => {
    // 31.12. 23:30 UTC is already January in Berlin.
    const now = new Date("2026-12-31T23:30:00Z");
    expect(isClosedMonth(2026, 12, now)).toBe(true);
    expect(isClosedMonth(2027, 1, now)).toBe(false);
  });

  it("carries the remainder into the next month's income", () => {
    const chain = computeChain([
      simpleMonth(2026, 1, 2000, 1500, 100), // rest 400
      simpleMonth(2026, 2, 2000, 1800), // 2000 + 400 - 1800 = 600
    ]);

    expect(chain.get(monthKey(2026, 2))).toMatchObject({
      carry: 400,
      income: 2400,
      restbetrag: 600,
      hasPrev: true,
      carryFrom: { year: 2026, month: 1 },
    });
  });

  it("propagates through the whole chain", () => {
    const chain = computeChain([
      simpleMonth(2026, 1, 1000, 900), // rest 100
      simpleMonth(2026, 2, 1000, 900), // rest 200
      simpleMonth(2026, 3, 1000, 900), // rest 300
    ]);

    expect(chain.get(monthKey(2026, 3))?.restbetrag).toBe(300);
    expect(chain.get(monthKey(2026, 3))?.carry).toBe(200);
  });

  it("carries a negative remainder forward", () => {
    const chain = computeChain([
      simpleMonth(2026, 1, 1000, 1200), // rest -200
      simpleMonth(2026, 2, 1000, 500),
    ]);

    expect(chain.get(monthKey(2026, 2))).toMatchObject({
      carry: -200,
      income: 800,
      restbetrag: 300,
    });
  });

  it("skips gaps and names the month the carry comes from", () => {
    const chain = computeChain([
      simpleMonth(2026, 1, 1000, 600), // rest 400
      // February deleted
      simpleMonth(2026, 3, 1000, 1000),
    ]);

    expect(chain.has(monthKey(2026, 2))).toBe(false);
    expect(chain.get(monthKey(2026, 3))).toMatchObject({
      carry: 400,
      hasPrev: true,
      carryFrom: { year: 2026, month: 1 },
    });
  });

  it("carries across the year boundary", () => {
    const chain = computeChain([
      simpleMonth(2025, 12, 1000, 750),
      simpleMonth(2026, 1, 1000, 1000),
    ]);

    expect(chain.get(monthKey(2026, 1))).toMatchObject({
      carry: 250,
      carryFrom: { year: 2025, month: 12 },
    });
  });

  it("sorts unsorted input chronologically", () => {
    const chain = computeChain([
      simpleMonth(2026, 3, 1000, 1000),
      simpleMonth(2025, 11, 1000, 900), // rest 100
      simpleMonth(2026, 1, 1000, 950), // 1000 + 100 - 950 = 150
    ]);

    expect(chain.get(monthKey(2026, 1))?.restbetrag).toBe(150);
    expect(chain.get(monthKey(2026, 3))).toMatchObject({
      carry: 150,
      carryFrom: { year: 2026, month: 1 },
    });
  });

  it("does not mutate the input array", () => {
    const input = [simpleMonth(2026, 2, 1), simpleMonth(2026, 1, 1)];
    computeChain(input);
    expect(input.map((m) => m.month)).toEqual([2, 1]);
  });

  it("recomputes later months when an earlier month changes", () => {
    const before = computeChain([
      simpleMonth(2026, 1, 1000, 500),
      simpleMonth(2026, 2, 1000, 1000),
    ]);
    const after = computeChain([
      simpleMonth(2026, 1, 1000, 800),
      simpleMonth(2026, 2, 1000, 1000),
    ]);

    expect(before.get(monthKey(2026, 2))?.restbetrag).toBe(500);
    expect(after.get(monthKey(2026, 2))?.restbetrag).toBe(200);
  });

  it("ignores previous months when carry-over is disabled", () => {
    const chain = computeChain(
      [simpleMonth(2026, 1, 1000, 500), simpleMonth(2026, 2, 1000, 900)],
      false,
    );

    expect(chain.get(monthKey(2026, 2))).toMatchObject({
      carry: 0,
      income: 1000,
      restbetrag: 100,
      hasPrev: false,
      carryFrom: null,
    });
  });
});

describe("monthKey", () => {
  // The pages and MonthChip build the same "2026-7" keys by hand.
  it("uses the unpadded year-month format", () => {
    expect(monthKey(2026, 7)).toBe("2026-7");
    expect(monthKey(2026, 12)).toBe("2026-12");
  });
});

describe("maxSelectableMonth", () => {
  it("opens the whole current year from January to November", () => {
    expect(maxSelectableMonth(new Date(2026, 0, 1))).toEqual({ year: 2026, month: 12 });
    expect(maxSelectableMonth(new Date(2026, 10, 30, 23, 59))).toEqual({ year: 2026, month: 12 });
  });

  it("opens the whole next year in December", () => {
    expect(maxSelectableMonth(new Date(2026, 11, 1))).toEqual({ year: 2027, month: 12 });
    expect(maxSelectableMonth(new Date(2026, 11, 31, 23, 59))).toEqual({ year: 2027, month: 12 });
  });

  it("locks the next year before December", () => {
    const max = maxSelectableMonth(new Date(2026, 6, 15));
    expect(isMonthAfter(2026, 12, max)).toBe(false);
    expect(isMonthAfter(2027, 1, max)).toBe(true);
  });
});
