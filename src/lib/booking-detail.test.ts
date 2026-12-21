import { describe, expect, it } from "vitest";

import { guessRate, kindOf, monthChoices, placeInMonth, repeatText, shiftMonth, type DetailColumn } from "@/lib/booking-detail";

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

describe("guessRate", () => {
  const dec = { year: 2026, month: 12 };
  const booking = { month: dec, cents: 5000, date: "2026-12-15", text: "Muster Amt" };
  const paid = (month: number, cents = 5000, year = 2026) => ({ month: { year, month }, cents });

  it("counts the months right before it, up to the first gap", () => {
    expect(guessRate(booking, [paid(11), paid(10), paid(8)])).toEqual({
      first: { year: 2026, month: 10 },
      count: null,
      earlier: 2,
    });
  });
  it("ignores other amounts and starts with this booking when alone", () => {
    expect(guessRate(booking, [paid(11, 1299)])).toEqual({ first: dec, count: null, earlier: 0 });
  });
  it("trusts the number in the bank text, across the year", () => {
    const jan = { ...booking, month: { year: 2027, month: 1 }, date: "2027-01-15", text: "Rate 3 von 12" };
    expect(guessRate(jan, [paid(12), paid(11), paid(10)])).toEqual({
      first: { year: 2026, month: 11 },
      count: 12,
      earlier: 2,
    });
  });
});

describe("repeatText", () => {
  const dec = { year: 2026, month: 12 };
  it("names the rhythm or the installment", () => {
    expect(repeatText(null, dec)).toBe("Nein");
    expect(repeatText({ every: 1, installment: null, dueDay: 1 }, dec)).toBe("Jeden Monat");
    expect(repeatText({ every: 12, installment: null, dueDay: 1 }, dec)).toBe("Jährlich");
    expect(
      repeatText({ every: 1, installment: { count: 10, first: { year: 2026, month: 8 } }, dueDay: 15 }, dec),
    ).toBe("Rate 5 von 10");
  });
});
