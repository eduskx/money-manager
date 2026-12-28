import { describe, expect, it } from "vitest";

import { countingMonth, incomeFits, isMonthEndBooking } from "./salary-month";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const gehalt = (amount = 2365.77, matchKey: string | null = null) => ({
  id: "g",
  section: "INCOME" as const,
  columnId: null,
  label: "Gehalt",
  amount,
  dueDay: 30,
  matchKey,
});
const salary = { key: "factory innovations", counterparty: "Factory Innovations GmbH", purpose: "Lohn 11/2026", amount: 2365.77 };

describe("isMonthEndBooking", () => {
  it("covers the last 7 days of a month", () => {
    expect(isMonthEndBooking(d("2026-11-24"))).toBe(true);
    expect(isMonthEndBooking(d("2026-11-23"))).toBe(false);
    expect(isMonthEndBooking(d("2026-02-22"))).toBe(true);
    expect(isMonthEndBooking(d("2026-12-31"))).toBe(true);
  });
});

describe("countingMonth", () => {
  it("counts the salary of 30.11. for December when December plans it", () => {
    expect(countingMonth({ ...salary, bookingDate: d("2026-11-30") }, [gehalt(2365.77, "factory innovations")])).toEqual({
      year: 2026,
      month: 12,
    });
  });

  it("crosses the year", () => {
    expect(countingMonth({ ...salary, bookingDate: d("2026-12-30") }, [gehalt()])).toEqual({ year: 2027, month: 1 });
  });

  it("keeps the calendar month mid-month, for money out and without a plan", () => {
    expect(countingMonth({ ...salary, bookingDate: d("2026-11-15") }, [gehalt()])).toEqual({ year: 2026, month: 11 });
    expect(countingMonth({ ...salary, amount: -50, bookingDate: d("2026-11-30") }, [gehalt()])).toEqual({ year: 2026, month: 11 });
    expect(countingMonth({ ...salary, bookingDate: d("2026-11-30") }, [])).toEqual({ year: 2026, month: 11 });
  });
});

describe("countingMonth with a remembered sender", () => {
  const senders = new Set(["factory innovations"]);
  it("needs no plan, but only at the month end and for money in", () => {
    expect(countingMonth({ ...salary, bookingDate: d("2026-12-28") }, [], senders)).toEqual({ year: 2027, month: 1 });
    expect(countingMonth({ ...salary, bookingDate: d("2026-12-15") }, [], senders)).toEqual({ year: 2026, month: 12 });
    expect(countingMonth({ ...salary, amount: -5, bookingDate: d("2026-12-28") }, [], senders)).toEqual({ year: 2026, month: 12 });
    expect(countingMonth({ ...salary, key: null, bookingDate: d("2026-12-28") }, [], senders)).toEqual({ year: 2026, month: 12 });
  });
});

describe("incomeFits", () => {
  it("matches by learned key, label or amount from 300 €", () => {
    expect(incomeFits(gehalt(2000, "factory innovations"), salary)).toBe(true);
    expect(incomeFits(gehalt(2000, "other employer"), salary)).toBe(false);
    expect(incomeFits(gehalt(2300), { ...salary, key: null, purpose: null })).toBe(true);
    // A small gift never moves by amount alone.
    expect(incomeFits(gehalt(50), { key: "oma", counterparty: "Oma", purpose: "Geschenk", amount: 50 })).toBe(false);
    expect(incomeFits({ ...gehalt(), section: "EXPENSE" }, salary)).toBe(false);
  });
});
