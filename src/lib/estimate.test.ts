import { describe, expect, it } from "vitest";

import {
  daysLeftOf,
  expectedSpend,
  learnedEstimate,
  monthlyFromWeekly,
  switchEstimateMode,
  weekStart,
  weeklyHistory,
} from "./estimate";

describe("monthlyFromWeekly", () => {
  it("scales a weekly amount to the month's days", () => {
    expect(monthlyFromWeekly(90, 31)).toBe(398.57);
    expect(monthlyFromWeekly(70, 28)).toBe(280);
  });
});

describe("expectedSpend", () => {
  const dec = { days: 31, daysLeft: 14 };

  it("adds the weekly Richtwert for the days left", () => {
    // 90 €/week = 12,857 €/day × 14 days = 180 € still expected.
    expect(expectedSpend({ budgetLimit: 398.57, estimateWeekly: 90 }, 241.3, dec)).toBe(421.3);
  });

  it("spreads a monthly Richtwert evenly over the month", () => {
    expect(expectedSpend({ budgetLimit: 310, estimateWeekly: null }, 62.4, dec)).toBe(202.4);
  });

  it("grows when spending runs hot instead of capping at the plan", () => {
    expect(expectedSpend({ budgetLimit: 310, estimateWeekly: null }, 300, dec)).toBe(440);
  });

  it("counts only what was spent once the month is over", () => {
    expect(expectedSpend({ budgetLimit: 310, estimateWeekly: null }, 280, { days: 31, daysLeft: null })).toBe(280);
  });

  it("leaves fixed categories alone", () => {
    expect(expectedSpend({ budgetLimit: null, estimateWeekly: null }, 50, dec)).toBe(50);
  });
});

describe("weekStart", () => {
  it("returns the Monday of the week", () => {
    expect(weekStart("2026-12-18")).toBe("2026-12-14"); // Friday
    expect(weekStart("2026-12-14")).toBe("2026-12-14"); // Monday
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday
  });
});

describe("weeklyHistory", () => {
  const today = "2026-12-18"; // week of 14.12.

  it("averages the last eight complete weeks and keeps the running week apart", () => {
    const bookings = [
      { date: "2026-10-01", amount: 0 }, // first booking long ago
      { date: "2026-10-19", amount: 80 }, // week 1 of the window
      { date: "2026-10-27", amount: 100 },
      { date: "2026-11-03", amount: 60 },
      { date: "2026-11-05", amount: 30 },
      { date: "2026-12-08", amount: 90 },
      { date: "2026-12-09", amount: -10 }, // refund
      { date: "2026-12-15", amount: 64 }, // running week
    ];
    const h = weeklyHistory(bookings, today);
    expect(h.weeks).toHaveLength(8);
    expect(h.weeks[0].start).toBe("2026-10-19");
    expect(h.current).toEqual({ start: "2026-12-14", total: 64 });
    expect(h.average).toBe(44); // 350 / 8
  });

  it("averages only the weeks since the first booking", () => {
    const h = weeklyHistory(
      [
        { date: "2026-11-16", amount: 90 },
        { date: "2026-11-23", amount: 70 },
        { date: "2026-11-30", amount: 80 },
        { date: "2026-12-07", amount: 100 },
      ],
      today,
    );
    expect(h.weeks).toHaveLength(4);
    expect(h.average).toBe(85);
  });

  it("learns nothing from fewer than four complete weeks", () => {
    const h = weeklyHistory([{ date: "2026-12-01", amount: 90 }], today);
    expect(h.weeks).toHaveLength(2);
    expect(h.average).toBeNull();
  });
});

describe("learnedEstimate", () => {
  it("keeps a weekly Richtwert weekly", () => {
    expect(learnedEstimate({ budgetLimit: 380, estimateWeekly: 90 }, 87, 31)).toEqual({
      estimateWeekly: 87,
      budgetLimit: 385.29,
    });
  });

  it("turns the weekly average into a month plan for a monthly one", () => {
    expect(learnedEstimate({ budgetLimit: 100, estimateWeekly: null }, 30, 31)).toEqual({
      estimateWeekly: null,
      budgetLimit: 133,
    });
  });
});

describe("daysLeftOf", () => {
  it("counts today in the running month, all days ahead, none behind", () => {
    expect(daysLeftOf({ year: 2026, month: 12 }, "2026-12-18")).toBe(14);
    expect(daysLeftOf({ year: 2027, month: 2 }, "2026-12-18")).toBe(28);
    expect(daysLeftOf({ year: 2026, month: 11 }, "2026-12-18")).toBeNull();
  });
});

describe("switchEstimateMode", () => {
  const none = { parkedLimit: null, parkedWeekly: null, parkedAuto: false };

  it("parks the Richtwert under Feste Beträge", () => {
    const active = { budgetLimit: 400, estimateWeekly: null, estimateAuto: true, ...none };
    expect(switchEstimateMode(active, "sum", 31)).toEqual({
      budgetLimit: null,
      estimateWeekly: null,
      estimateAuto: false,
      parkedLimit: 400,
      parkedWeekly: null,
      parkedAuto: true,
    });
  });

  it("brings a weekly one back with this month's plan", () => {
    const parked = {
      budgetLimit: null,
      estimateWeekly: null,
      estimateAuto: false,
      parkedLimit: 385.71,
      parkedWeekly: 90,
      parkedAuto: false,
    };
    expect(switchEstimateMode(parked, "limit", 28)).toEqual({
      budgetLimit: 360,
      estimateWeekly: 90,
      estimateAuto: false,
      ...none,
    });
  });

  it("changes nothing when already in that mode or nothing is parked", () => {
    const empty = { budgetLimit: null, estimateWeekly: null, estimateAuto: false, ...none };
    expect(switchEstimateMode(empty, "sum", 31)).toBeNull();
    expect(switchEstimateMode(empty, "limit", 31)).toBeNull();
    const active = { budgetLimit: 400, estimateWeekly: null, estimateAuto: false, ...none };
    expect(switchEstimateMode(active, "limit", 31)).toBeNull();
  });
});
