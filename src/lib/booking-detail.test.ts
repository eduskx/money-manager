import { describe, expect, it } from "vitest";

import { kindOf, monthChoices, placeInMonth, shiftMonth, type DetailColumn } from "@/lib/booking-detail";

const column = (id: string, name: string): DetailColumn => ({ id, name, emoji: null, fixed: false, budgetLimit: null });

describe("shiftMonth", () => {
  it("crosses the year in both directions", () => {
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
  });
});

describe("monthChoices", () => {
  const dec = { year: 2026, month: 12 };
  it("offers the month before and after the booking", () => {
    expect(monthChoices(dec, dec).map((m) => m.month)).toEqual([11, 12, 1]);
  });
  it("keeps the month it counts for, in order", () => {
    expect(monthChoices(dec, { year: 2026, month: 9 }).map((m) => m.month)).toEqual([9, 11, 12, 1]);
  });
});

describe("placeInMonth", () => {
  const nov = [column("n1", "Essen")];
  const dec = [column("d1", "Luxus"), column("d2", " essen ")];
  it("finds the category by name", () => {
    expect(placeInMonth({ kind: "column", columnId: "n1" }, nov, dec)).toEqual({ kind: "column", columnId: "d2" });
  });
  it("is null when the month lacks the category", () => {
    expect(placeInMonth({ kind: "column", columnId: "d1" }, dec, nov)).toBeNull();
  });
  it("keeps income, Rücklagen and ignored as they are", () => {
    expect(placeInMonth({ kind: "section", section: "INCOME" }, nov, dec)).toEqual({ kind: "section", section: "INCOME" });
  });
});

describe("kindOf", () => {
  it("tells an open booking from an ignored one", () => {
    expect(kindOf(null)).toBeNull();
    expect(kindOf({ kind: "ignore" })).toBe("IGNORE");
    expect(kindOf({ kind: "column", columnId: "x" })).toBe("EXPENSE");
  });
});
