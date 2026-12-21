import { describe, expect, it } from "vitest";

import { entryStatusView, openTotal, splitPaid } from "./entry-pill";

const dec = { month: { year: 2026, month: 12 }, today: "2026-12-17", active: true };
const rent = { section: "EXPENSE", amount: 850, dueDay: 1, paid: 0 };

describe("entryStatusView", () => {
  it("shows only the due day without bank data and in the Vorlage", () => {
    expect(entryStatusView(rent, null)).toEqual({ kind: "plan", text: "fällig am 1.", tone: "muted" });
    expect(entryStatusView({ ...rent, dueDay: null }, { ...dec, active: false }).text).toBe("kein Termin");
  });

  it("follows the status with bank data", () => {
    expect(entryStatusView({ ...rent, paid: 850 }, dec)).toEqual({ kind: "paid", text: "bezahlt", tone: "positive" });
    expect(entryStatusView(rent, dec)).toEqual({ kind: "overdue", text: "fällig am 1. · überfällig", tone: "warning" });
    expect(entryStatusView({ ...rent, dueDay: 20 }, dec).text).toBe("fällig am 20.");
    expect(entryStatusView({ ...rent, dueDay: null }, dec).text).toBe("kein Termin");
    expect(entryStatusView({ ...rent, dueDay: 20, paid: 800 }, dec).text).toMatch(/^50,00\s€ offen$/);
  });

  it("speaks of income in its own words", () => {
    const salary = { section: "INCOME", amount: 2800, dueDay: 1, paid: 0 };
    expect(entryStatusView({ ...salary, paid: 2812 }, dec).text).toBe("eingegangen");
    expect(entryStatusView(salary, dec).text).toBe("fällig am 1. · noch nicht da");
  });

  it("says when an entry was ticked by hand", () => {
    expect(entryStatusView({ ...rent, paid: 850, markedPaid: true }, dec)).toEqual({
      kind: "paid",
      text: "von Hand abgehakt",
      tone: "positive",
    });
  });
});

describe("openTotal", () => {
  const items = [
    { ...rent, paid: 850 },
    { ...rent, amount: 20, dueDay: 20 },
    { ...rent, amount: 55, dueDay: null },
    { ...rent, amount: 65, dueDay: 28, paid: 40 },
  ];

  it("adds the open amounts of everything not paid yet", () => {
    expect(openTotal(items, dec)).toBe(20 + 55 + 25);
  });

  it("is zero when everything is paid", () => {
    expect(openTotal([{ ...rent, paid: 850 }], dec)).toBe(0);
  });

  it("is null without bank data and in the Vorlage", () => {
    expect(openTotal(items, null)).toBeNull();
    expect(openTotal(items, { ...dec, active: false })).toBeNull();
  });
});

describe("splitPaid", () => {
  const internet = { ...rent, amount: 40, dueDay: 3, paid: 40 };
  const power = { ...rent, amount: 78, dueDay: 28, paid: 20 };
  const paidRent = { ...rent, paid: 850 };

  it("keeps only what is still expected, in the household's order", () => {
    expect(splitPaid([paidRent, power, internet], dec)).toEqual({ expected: [power], paid: [paidRent, internet] });
  });

  it("expects everything without bank data", () => {
    expect(splitPaid([paidRent, power], null)).toEqual({ expected: [paidRent, power], paid: [] });
    expect(splitPaid([paidRent], { ...dec, active: false }).paid).toEqual([]);
  });
});
