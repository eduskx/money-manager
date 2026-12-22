import { describe, expect, it } from "vitest";

import { balanceLeft, moneyLeft } from "./forecast";
import { earlierWeeksOver, weekPlan } from "./week-plan";

const DEC = { year: 2026, month: 12 };
const TODAY = "2026-12-22"; // Tuesday
const earlier = [
  { date: "2026-12-04", amount: 78 },
  { date: "2026-12-12", amount: 71 },
  { date: "2026-12-17", amount: 22.8 },
  { date: "2026-12-19", amount: 58.2 },
];

describe("weekPlan", () => {
  it("keeps this week and the next in full although the weeks before cost more", () => {
    const plan = weekPlan(60, earlier, DEC, TODAY);
    expect(plan.weeks.map((w) => [w.from, w.to, w.state, w.spent, w.reserved])).toEqual([
      [1, 6, "past", 78, 0],
      [7, 13, "past", 71, 0],
      [14, 20, "past", 81, 0],
      [21, 27, "now", 0, 60],
      [28, 31, "next", 0, 60],
    ]);
    expect(plan).toMatchObject({ spent: 230, reserved: 120 });
    expect(earlierWeeksOver(plan)).toBe(true);
  });

  it("takes this week's spending only from this week's amount", () => {
    const partly = weekPlan(60, [...earlier, { date: "2026-12-22", amount: 52.3 }], DEC, TODAY);
    expect(partly.reserved).toBe(67.7);
    const over = weekPlan(60, [...earlier, { date: "2026-12-22", amount: 95 }], DEC, TODAY);
    expect(over.reserved).toBe(60);
  });

  it("never sets aside more than the week's amount after a refund", () => {
    expect(weekPlan(60, [{ date: "2026-12-21", amount: -15 }], DEC, TODAY).reserved).toBe(120);
  });

  it("sets nothing aside for days that belong to a neighbour month's week", () => {
    // 1.–3. January 2027 end the week of 28 December.
    const plan = weekPlan(60, [{ date: "2027-01-02", amount: 40 }], { year: 2027, month: 1 }, "2027-01-01");
    expect(plan.weeks[0]).toMatchObject({ from: 1, to: 3, state: "now", owned: false, spent: 40, reserved: 0 });
    expect(plan.reserved).toBe(240);
  });

  it("counts a booking from another month in the nearest week", () => {
    const plan = weekPlan(60, [{ date: "2026-11-29", amount: 10 }, { date: "2027-01-02", amount: 5 }], DEC, TODAY);
    expect(plan.weeks[0].spent).toBe(10);
    expect(plan.weeks[4]).toMatchObject({ spent: 5, reserved: 55 });
    expect(plan.spent).toBe(15);
  });
});

describe("what is left with reserved weeks", () => {
  const rest = { planRuecklagen: 0, actualRuecklagen: 0 };
  const left = (spent: number, reserved: number, balance: number) =>
    balanceLeft({ balance, held: 0, columns: [{ plan: 300, actual: spent, reserved }], ...rest }).free;

  it("does not move when the weekly shopping is booked within its amount", () => {
    expect(left(230, 120, 500)).toBe(380);
    expect(left(282.3, 67.7, 447.7)).toBe(380);
  });

  it("counts spent plus reserved without an account balance", () => {
    const money = moneyLeft({
      carry: 0,
      incomeEntries: [],
      actualIncome: 1000,
      columns: [{ plan: 300, actual: 230, reserved: 120 }],
      ...rest,
    });
    expect(money).toMatchObject({ expenses: 350, free: 650 });
  });
});
