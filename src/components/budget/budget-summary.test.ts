import { describe, expect, it } from "vitest";

import { budgetSummary, countedIncome } from "./budget-summary";

const totals = {
  income: 2812.05,
  ausgaben: 1497.86,
  ruecklagen: 400,
  restbetrag: 914.19,
};

describe("budgetSummary", () => {
  it("splits the income into Ausgaben, Rücklagen and übrig", () => {
    const s = budgetSummary(totals, null, null);
    expect(s.over).toBe(false);
    expect(s.split.map((x) => Math.round(x.percent))).toEqual([53, 14, 33]);
    expect(s.ist).toBeNull();
  });

  it("adds the carry-over to the actual income, like the plan does", () => {
    const s = budgetSummary(totals, 120, {
      income: 2450,
      expenses: 1080.33,
      ruecklagen: 100,
    });
    expect(s.ist?.income).toBe(2570);
    expect(s.ist?.incomeReceived).toBe(2570);
  });

  it("counts the planned salary before it arrives and names what is missing", () => {
    const s = budgetSummary(
      totals,
      120,
      { income: 0, expenses: 0, ruecklagen: 0 },
      [{ amount: 2692.05, paid: 0 }],
    );
    expect(s.ist?.income).toBe(2812.05);
    expect(s.ist?.incomeReceived).toBe(120);
    expect(s.ist?.incomeMissing).toBe(2692.05);
  });

  it("shows the same rest as Start: per category the larger of plan and actual", () => {
    // Edu's December 2026: plan rest 153,78 €, three categories over plan.
    const dec = {
      income: 2365.77,
      ausgaben: 2211.99,
      ruecklagen: 0,
      restbetrag: 153.78,
    };
    const columns = [
      { plan: 658.55, actual: 700.12 },
      { plan: 699.39, actual: 741.4 },
      { plan: 128.66, actual: 172.86 },
      { plan: 333, actual: 0 },
      { plan: 392.39, actual: 308.69 },
    ];
    const s = budgetSummary(
      dec,
      0,
      { income: 0, expenses: 1923.07, ruecklagen: 0 },
      [{ amount: 2365.77, paid: 0 }],
      columns,
    );
    expect(s.saldo).toBe(26);
    expect(s.planOnly).toBe(false);
    expect(s.split[0].amount).toBe(2339.77);
  });

  it("compares the planned parts with each other when the plan exceeds the income", () => {
    const s = budgetSummary(
      { income: 1000, ausgaben: 900, ruecklagen: 300, restbetrag: -200 },
      null,
      null,
    );
    expect(s.over).toBe(true);
    expect(s.split.map((x) => x.percent)).toEqual([75, 25, 0]);
  });

  it("keeps an empty bar without income", () => {
    const s = budgetSummary(
      { income: 0, ausgaben: 0, ruecklagen: 0, restbetrag: 0 },
      null,
      null,
    );
    expect(s.split.every((x) => x.percent === 0)).toBe(true);
  });
});

describe("countedIncome", () => {
  it("counts the plan while nothing came in", () => {
    expect(countedIncome([{ amount: 2500, paid: 0 }], 0)).toEqual({
      counted: 2500,
      missing: 2500,
    });
  });

  it("counts the actual amount once it is there, even above the plan", () => {
    expect(countedIncome([{ amount: 2500, paid: 2600 }], 2600)).toEqual({
      counted: 2600,
      missing: 0,
    });
  });

  it("counts a smaller payment plus the rest still expected", () => {
    expect(countedIncome([{ amount: 2500, paid: 2400 }], 2400)).toEqual({
      counted: 2500,
      missing: 100,
    });
  });

  it("does not let an early side income hide the missing salary", () => {
    const entries = [
      { amount: 2500, paid: 0 },
      { amount: 300, paid: 300 },
    ];
    expect(countedIncome(entries, 300)).toEqual({
      counted: 2800,
      missing: 2500,
    });
  });

  it("adds money in without a plan entry on top of the missing salary", () => {
    // Unplanned money in must not stand in for the salary.
    expect(countedIncome([{ amount: 2500, paid: 0 }], 3000)).toEqual({
      counted: 5500,
      missing: 2500,
    });
  });

  it("counts zero and negative entries with their plan amount", () => {
    expect(
      countedIncome(
        [
          { amount: 0, paid: 0 },
          { amount: -50, paid: 0 },
        ],
        10,
      ),
    ).toEqual({ counted: -40, missing: 0 });
  });

  it("never lowers the income when a missing salary is ticked by hand", () => {
    // Ticked: paid = plan, but no booking is linked yet.
    expect(countedIncome([{ amount: 2422, paid: 2422, linked: 0 }], 0)).toEqual({
      counted: 2422,
      missing: 0,
    });
  });

  it("counts a ticked entry with the larger of plan and linked money", () => {
    expect(
      countedIncome([{ amount: 2422, paid: 2500, linked: 2500 }], 2500),
    ).toEqual({ counted: 2500, missing: 0 });
    expect(
      countedIncome([{ amount: 2422, paid: 2422, linked: 2000 }], 2000),
    ).toEqual({ counted: 2422, missing: 0 });
  });

  it("subtracts a negative correction entry instead of counting it as 0", () => {
    // July 2026: Gehalt 1.730,87 + Einstiegsgeld 281,50 (both linked) and a
    // typed "Vormonat −74,98" no booking can ever pay.
    const entries = [
      { amount: 1730.87, paid: 1730.87 },
      { amount: 281.5, paid: 281.5 },
      { amount: -74.98, paid: 0 },
    ];
    expect(countedIncome(entries, 2012.37)).toEqual({ counted: 1937.39, missing: 0 });
  });

  it("is the actual income when there are no entries", () => {
    expect(countedIncome([], 123.45)).toEqual({ counted: 123.45, missing: 0 });
  });
});
