import { describe, expect, it } from "vitest";

import { budgetStartOf, isBeforeStart, laterDate, monthStartDate, openingSuggestion } from "./budget-start";

describe("budget start", () => {
  it("reads the household columns", () => {
    expect(budgetStartOf({ startYear: null, startMonth: 11, openingBalance: 5 })).toBeNull();
    expect(budgetStartOf({ startYear: 2026, startMonth: 11, openingBalance: "412.30" })).toEqual({
      year: 2026,
      month: 11,
      opening: 412.3,
    });
    expect(budgetStartOf({ startYear: 2026, startMonth: 11, openingBalance: null })?.opening).toBe(0);
  });

  it("tells months before the start", () => {
    const start = { year: 2026, month: 11 };
    expect(isBeforeStart({ year: 2026, month: 10 }, start)).toBe(true);
    expect(isBeforeStart({ year: 2026, month: 11 }, start)).toBe(false);
    expect(isBeforeStart({ year: 2025, month: 12 }, start)).toBe(true);
    expect(isBeforeStart({ year: 2026, month: 1 }, null)).toBe(false);
  });

  it("takes the later date", () => {
    const a = monthStartDate({ year: 2026, month: 7 });
    const b = monthStartDate({ year: 2026, month: 11 });
    expect(laterDate(a, b)).toBe(b);
    expect(laterDate(null, a)).toBe(a);
    expect(laterDate(b, null)).toBe(b);
    expect(b.toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });

  it("suggests the balance at the start without money that counts later", () => {
    // 1.000 € today, −1.146,64 € net booked since 1.11., the salary of 30.10.
    // (2.146,64 €) already counts for November.
    expect(openingSuggestion({ balance: 1000, bookedSince: -1146.64, countedLater: 2146.64 })).toEqual({
      atStart: 2146.64,
      countedLater: 2146.64,
      amount: 0,
    });
    expect(openingSuggestion({ balance: 500.1, bookedSince: 0.05, countedLater: 0 }).amount).toBe(500.05);
  });
});
