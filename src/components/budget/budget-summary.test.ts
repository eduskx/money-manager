import { describe, expect, it } from "vitest";

import { budgetSummary } from "./budget-summary";

const totals = { income: 2812.05, ausgaben: 1497.86, ruecklagen: 400, restbetrag: 914.19 };

describe("budgetSummary", () => {
  it("splits the income into Ausgaben, Rücklagen and frei", () => {
    const s = budgetSummary(totals, null, null);
    expect(s.over).toBe(false);
    expect(s.split.map((x) => Math.round(x.percent))).toEqual([53, 14, 33]);
    expect(s.ist).toBeNull();
  });

  it("adds the carry-over to the actual income, like the plan does", () => {
    const s = budgetSummary(totals, 120, { income: 2450, expenses: 1080.33, ruecklagen: 100 });
    expect(s.ist?.income).toBe(2570);
    expect(s.ist?.saldo).toBeCloseTo(1389.67, 2);
  });

  it("shows a negative actual Saldo before the salary arrives", () => {
    const s = budgetSummary(totals, null, { income: 0, expenses: 300, ruecklagen: 0 });
    expect(s.ist?.saldo).toBe(-300);
  });

  it("compares the planned parts with each other when the plan exceeds the income", () => {
    const s = budgetSummary({ income: 1000, ausgaben: 900, ruecklagen: 300, restbetrag: -200 }, null, null);
    expect(s.over).toBe(true);
    expect(s.split.map((x) => x.percent)).toEqual([75, 25, 0]);
  });

  it("keeps an empty bar without income", () => {
    const s = budgetSummary({ income: 0, ausgaben: 0, ruecklagen: 0, restbetrag: 0 }, null, null);
    expect(s.split.every((x) => x.percent === 0)).toBe(true);
  });
});
