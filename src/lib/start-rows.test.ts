import { describe, expect, it } from "vitest";

import { balanceBar, freePercent, moneyLeftBar, startRows, type StartRowColumn } from "./start-rows";

// Intl puts a no-break space before "€".
const sp = (text: string | null) => text?.replace(/\u00a0/g, " ") ?? null;
const today = new Date("2026-12-18T00:00:00Z");
const month = { year: 2026, month: 12, days: 31, daysLeft: 14 };

const fixkosten: StartRowColumn = {
  id: "fix",
  name: "Fixkosten",
  emoji: null,
  budgetLimit: null,
  estimateWeekly: null,
  plan: 1117.86,
  actual: 976.98,
  entries: [
    { label: "Miete", amount: 890, dueDay: 1, paid: 890 },
    { label: "Internet", amount: 39.99, dueDay: 15, paid: 0 },
    { label: "Strom", amount: 100.89, dueDay: 28, paid: 0 },
  ],
};
const einkaeufe: StartRowColumn = {
  id: "ess",
  name: "Einkäufe",
  emoji: "🛒",
  budgetLimit: 398.57,
  estimateWeekly: 90,
  plan: 398.57,
  actual: 103.35,
  entries: [],
};

describe("startRows", () => {
  it("shows what is open and overdue for fixed costs and counts Richtwerte in full", () => {
    const rows = startRows({ columns: [fixkosten, einkaeufe], reserves: { plan: 400, actual: 0 }, active: true, month, today });
    expect(rows.map((r) => [r.name, r.amount, r.approximate, sp(r.detail), sp(r.warning)])).toEqual([
      ["Fixkosten", 1117.86, false, "140,88 € offen", "Internet überfällig"],
      ["Einkäufe", 398.57, true, "≈ 90 € / Woche · 103 € bisher", null],
      ["Rücklagen", 400, false, "noch nicht überwiesen", null],
    ]);
  });

  it("names an overrun of fixed costs", () => {
    const [row] = startRows({
      columns: [{ ...fixkosten, actual: 1200 }],
      reserves: { plan: 0, actual: 0 },
      active: true,
      month,
      today,
    });
    expect(row.amount).toBe(1200);
    expect(sp(row.warning)).toBe("82,14 € über Plan");
  });

  it("shows the plan without bank data", () => {
    const rows = startRows({ columns: [fixkosten, einkaeufe], reserves: { plan: 400, actual: 0 }, active: false, month, today });
    expect(rows.map((r) => [r.amount, sp(r.detail)])).toEqual([
      [1117.86, "3 Einträge"],
      [398.57, "≈ 90 € / Woche"],
      [400, "laut Plan"],
    ]);
  });

  it("counts spending above the Richtwert as it is, no longer as an estimate", () => {
    const [row] = startRows({
      columns: [{ ...einkaeufe, actual: 452.1 }],
      reserves: { plan: 0, actual: 0 },
      active: true,
      month,
      today,
    });
    expect(row).toMatchObject({ amount: 452.1, approximate: false });
  });
});

describe("a weekly Richtwert with its coming weeks reserved", () => {
  it("takes what was spent plus the reserved weeks, the reserved part is open", () => {
    const [row] = startRows({
      columns: [{ ...einkaeufe, estimateWeekly: 60, budgetLimit: 300, plan: 300, actual: 230, reserved: 120 }],
      reserves: { plan: 0, actual: 0 },
      active: true,
      month,
      today,
    });
    expect(row).toMatchObject({ amount: 350, open: 120, approximate: true });
  });
});

describe("moneyLeftBar and freePercent", () => {
  it("splits the income and says how much stays free", () => {
    const rows = startRows({ columns: [fixkosten, einkaeufe], reserves: { plan: 400, actual: 0 }, active: true, month, today });
    expect(moneyLeftBar(rows, 2812.05)).toEqual({ fixed: 1117.86, estimates: 398.57, reserves: 400, free: 895.62 });
    expect(freePercent(895.62, 2812.05)).toBe(32);
    expect(freePercent(-5, 2812.05)).toBeNull();
  });
});

describe("rows and bar from the account balance", () => {
  it("say what was spent of the plan and what is still open", () => {
    const rows = startRows({
      columns: [fixkosten, einkaeufe],
      reserves: { plan: 400, actual: 100 },
      active: true,
      fromBalance: true,
      month,
      today,
    });
    expect(rows.map((r) => [r.name, r.open, sp(r.detail)])).toEqual([
      ["Fixkosten", 140.88, "976,98 € von 1.117,86 €"],
      ["Einkäufe", 295.22, "≈ 90 € / Woche · 103 € bisher"],
      ["Rücklagen", 300, "100,00 € von 400,00 € überwiesen"],
    ]);
    expect(balanceBar(rows, 1000)).toEqual({ fixed: 140.88, estimates: 295.22, reserves: 300, free: 263.9 });
    expect(balanceBar(rows, 500).free).toBe(0);
  });
});
