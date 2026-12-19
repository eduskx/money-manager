import { describe, expect, it } from "vitest";

import { balanceLeft, dueItems, isMonthEndDay, moneyLeft } from "./forecast";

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

  it("keeps the same number when the missing salary is ticked by hand", () => {
    // Edu's December: ticking "Gehalt" must not drop the income by 2.422 €.
    const input = {
      carry: 0,
      actualIncome: 0,
      planRuecklagen: 0,
      actualRuecklagen: 0,
      columns: [{ plan: 2000, actual: 1500 }],
    };
    const open = moneyLeft({ ...input, incomeEntries: [{ amount: 2422, paid: 0, linked: 0 }] });
    const ticked = moneyLeft({ ...input, incomeEntries: [{ amount: 2422, paid: 2422, linked: 0 }] });
    expect(ticked).toEqual(open);
    expect(ticked.income).toBe(2422);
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

describe("balanceLeft", () => {
  it("is the balance minus what is still open (Edu's December)", () => {
    const left = balanceLeft({
      balance: 614.83,
      held: 0,
      columns: [
        { plan: 699.39, actual: 699.39 },
        { plan: 392.39, actual: 253.7 },
        { plan: 128.66, actual: 179.51 },
        { plan: 658.55, actual: 772.63 },
        { plan: 333, actual: 50 },
      ],
      planRuecklagen: 0,
      actualRuecklagen: 0,
    });
    expect(left).toEqual({ balance: 614.83, held: 0, open: 421.69, free: 193.14 });
  });

  it("keeps next month's salary aside and counts open Rücklagen", () => {
    const left = balanceLeft({
      balance: 2558.91,
      held: 2365.77,
      columns: [{ plan: 100, actual: 100 }],
      planRuecklagen: 200,
      actualRuecklagen: 50,
    });
    expect(left.open).toBe(150);
    expect(left.free).toBe(43.14);
  });
});

describe("isMonthEndDay", () => {
  it("covers the last seven days", () => {
    expect(isMonthEndDay(24, 31)).toBe(false);
    expect(isMonthEndDay(25, 31)).toBe(true);
    expect(isMonthEndDay(22, 28)).toBe(true);
    expect(isMonthEndDay(21, 28)).toBe(false);
  });
});
