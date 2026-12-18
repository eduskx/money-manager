import { describe, expect, it } from "vitest";

import { dueItems, monthForecast } from "./forecast";

describe("monthForecast", () => {
  const base = { carry: 200, planIncome: 2800, planRuecklagen: 400 };

  it("equals the plan rest before anything happened", () => {
    const f = monthForecast({ ...base, actualIncome: 0, actualRuecklagen: 0, columns: [{ plan: 1500, actual: 0 }] });
    expect(f).toMatchObject({ expectedIncome: 3000, open: 1900, committed: 1900, free: 1100, received: 200 });
  });

  it("keeps overruns and counts more income than planned", () => {
    const f = monthForecast({
      ...base,
      actualIncome: 2900,
      actualRuecklagen: 400,
      columns: [
        { plan: 1000, actual: 1200 }, // 200 over
        { plan: 500, actual: 100 }, // 400 still open
      ],
    });
    expect(f).toMatchObject({ expectedIncome: 3100, spent: 1300, open: 400, committed: 2100, free: 1000 });
  });
});

describe("monthForecast with Richtwerte", () => {
  it("uses the expected spend instead of the full plan", () => {
    const f = monthForecast({
      carry: 0,
      planIncome: 2800,
      actualIncome: 2800,
      planRuecklagen: 0,
      actualRuecklagen: 0,
      columns: [{ plan: 400, actual: 240, expected: 420 }],
    });
    expect(f).toMatchObject({ spent: 240, open: 180, committed: 420, free: 2380 });
  });

  it("never expects less than was already spent", () => {
    const f = monthForecast({
      carry: 0,
      planIncome: 1000,
      actualIncome: 1000,
      planRuecklagen: 0,
      actualRuecklagen: 0,
      columns: [{ plan: 400, actual: 300, expected: 250 }],
    });
    expect(f).toMatchObject({ open: 0, committed: 300 });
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
