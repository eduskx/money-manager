import { describe, expect, it } from "vitest";

import { entryStatusView, groupByStatus } from "./entry-pill";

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
});

describe("groupByStatus", () => {
  const items = [
    { id: "miete", ...rent, paid: 850 },
    { id: "handy", ...rent, amount: 20, dueDay: 20 },
    { id: "gym", ...rent, amount: 30, dueDay: 10 },
    { id: "rundfunk", ...rent, amount: 55, dueDay: null },
    { id: "strom", ...rent, amount: 65, dueDay: 28, paid: 40 },
  ];

  it("puts open items first, overdue on top, then by due day", () => {
    const groups = groupByStatus(items, dec, "EXPENSE");
    expect(groups.map((g) => g.title)).toEqual(["Noch offen", "Bezahlt"]);
    expect(groups[0].entries.map((e) => e.id)).toEqual(["gym", "handy", "strom", "rundfunk"]);
    expect(groups[0].total).toBe(30 + 20 + 25 + 55);
    expect(groups[1].entries.map((e) => e.id)).toEqual(["miete"]);
    expect(groups[1].total).toBe(850);
  });

  it("leaves empty groups out and names paid income 'Eingegangen'", () => {
    const groups = groupByStatus([{ ...rent, section: "INCOME", paid: 850 }], dec, "INCOME");
    expect(groups.map((g) => g.title)).toEqual(["Eingegangen"]);
  });

  it("keeps one untitled group in plan order without bank data", () => {
    const groups = groupByStatus(items, null, "EXPENSE");
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("");
    expect(groups[0].entries).toBe(items);
  });
});
