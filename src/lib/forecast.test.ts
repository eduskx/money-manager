import { describe, expect, it } from "vitest";

import { dueItems, moneyLeft } from "./forecast";

describe("moneyLeft", () => {
  const base = { carry: 200, incomeEntries: [{ amount: 2800, paid: 0 }], planRuecklagen: 400 };

  it("equals the plan rest before anything happened", () => {
    const m = moneyLeft({ ...base, actualIncome: 0, actualRuecklagen: 0, columns: [{ plan: 1500, actual: 0 }] });
    expect(m).toEqual({ income: 3000, expenses: 1500, ruecklagen: 400, free: 1100 });
  });

  it("keeps overruns and counts more income than planned", () => {
    const m = moneyLeft({
      ...base,
      incomeEntries: [{ amount: 2800, paid: 2900 }],
      actualIncome: 2900,
      actualRuecklagen: 400,
      columns: [
        { plan: 1000, actual: 1200 }, // 200 over
        { plan: 500, actual: 100 }, // still counts 500
      ],
    });
    expect(m).toEqual({ income: 3100, expenses: 1700, ruecklagen: 400, free: 1000 });
  });

  it("takes a Richtwert in full, without projecting the spending so far", () => {
    // Edu's December: 400 € for groceries, 120 € spent in the first week.
    const m = moneyLeft({
      carry: 0,
      incomeEntries: [{ amount: 2800, paid: 0 }],
      actualIncome: 0,
      planRuecklagen: 0,
      actualRuecklagen: 0,
      columns: [{ plan: 400, actual: 120 }],
    });
    expect(m.free).toBe(2400);
  });

  it("counts the planned salary before it arrives, plus money in without an entry", () => {
    const m = moneyLeft({
      carry: 0,
      incomeEntries: [{ amount: 2365.77, paid: 0 }],
      actualIncome: 50,
      planRuecklagen: 0,
      actualRuecklagen: 0,
      columns: [],
    });
    expect(m.income).toBe(2415.77);
  });
});

describe("dueItems", () => {
  const dec = { year: 2026, month: 12 };
  const today = new Date("2026-12-17T00:00:00Z");
  const e = (id: string, dueDay: number | null, paid = 0, section = "EXPENSE") => ({
    id,
    label: id,
    amount: 50,
    dueDay,
    paid,
    section,
  });

  it("lists unpaid items with a due day, overdue first, then by day", () => {
    const items = dueItems([e("a", 28), e("b", 10), e("c", 20), e("d", 1, 50), e("e", null), e("f", 5, 0, "INCOME")], dec, today);
    expect(items.map((i) => [i.id, i.status])).toEqual([
      ["b", "overdue"],
      ["c", "open"],
      ["a", "open"],
    ]);
  });
});
