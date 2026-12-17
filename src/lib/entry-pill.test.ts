import { describe, expect, it } from "vitest";

import { entryPill } from "./entry-pill";

const dec = { month: { year: 2026, month: 12 }, today: "2026-12-17", active: true };
const rent = { section: "EXPENSE", amount: 850, dueDay: 1, paid: 0 };

describe("entryPill", () => {
  it("shows the due day or 'Termin' without bank data and in the Vorlage", () => {
    expect(entryPill(rent, null)).toEqual({ text: "fällig am 1.", tone: "muted" });
    expect(entryPill({ ...rent, dueDay: null }, { ...dec, active: false })).toEqual({ text: "Termin", tone: "muted" });
  });

  it("follows the status with bank data", () => {
    expect(entryPill({ ...rent, paid: 850 }, dec)).toEqual({ text: "bezahlt", tone: "positive" });
    expect(entryPill(rent, dec)).toEqual({ text: "überfällig", tone: "warning" });
    expect(entryPill({ ...rent, dueDay: 20 }, dec)).toEqual({ text: "fällig am 20.", tone: "muted" });
    expect(entryPill({ ...rent, dueDay: null }, dec)).toEqual({ text: "offen", tone: "muted" });
    expect(entryPill({ ...rent, dueDay: 20, paid: 800 }, dec).text).toMatch(/^50,00\s€ offen$/);
  });

  it("speaks of income in its own words", () => {
    const salary = { section: "INCOME", amount: 2800, dueDay: 1, paid: 0 };
    expect(entryPill({ ...salary, paid: 2812 }, dec).text).toBe("eingegangen");
    expect(entryPill(salary, dec).text).toBe("noch nicht da");
  });
});
