import { describe, expect, it } from "vitest";

import {
  buildCategoryDetail,
  buildOverview,
  isoWeek,
  periodsOf,
  type CategoryInfo,
  type SpendRow,
} from "./analytics";

const plan: CategoryInfo[] = [
  { name: "Fixkosten", emoji: "🔒", monthlyEstimate: null, weeklyEstimate: null },
  { name: "Einkäufe", emoji: "🛒", monthlyEstimate: 390, weeklyEstimate: 90 },
];

function row(date: string, category: string, amount: number, merchant: string | null = null): SpendRow {
  const [year, month] = date.split("-").map(Number);
  return { date, year, month, category, amount, merchant, merchantKey: merchant?.toLowerCase() ?? null };
}

describe("isoWeek", () => {
  it("numbers weeks like the calendar", () => {
    expect(isoWeek("2026-12-14")).toBe(51);
    expect(isoWeek("2026-12-18")).toBe(51);
    expect(isoWeek("2026-01-01")).toBe(1);
    expect(isoWeek("2027-01-01")).toBe(53); // Friday: still the last week of 2026
    expect(isoWeek("2027-01-04")).toBe(1);
  });
});

describe("periodsOf", () => {
  it("lists six months up to the selected one, never past today", () => {
    const months = periodsOf("monate", "2026-12-18", { year: 2027, month: 3 });
    expect(months.map((p) => p.key)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(months.at(-1)?.running).toBe(true);
    expect(periodsOf("monate", "2026-12-18", { year: 2026, month: 2 }).map((p) => p.label)).toEqual([
      "Sep",
      "Okt",
      "Nov",
      "Dez",
      "Jan",
      "Feb",
    ]);
  });

  it("lists eight Monday weeks ending with the running one", () => {
    const weeks = periodsOf("wochen", "2026-12-18", { year: 2026, month: 12 });
    expect(weeks).toHaveLength(8);
    expect(weeks.at(-1)).toEqual({ key: "2026-12-14", label: "51", running: true });
    expect(weeks[0].key).toBe("2026-10-26");
  });
});

describe("buildOverview", () => {
  const rows: SpendRow[] = [
    // Rent for December paid on 28.11 counts for December.
    { ...row("2026-11-28", "Fixkosten", 800, "Vermieter"), month: 12 },
    { ...row("2026-10-28", "Fixkosten", 800, "Vermieter"), month: 11 },
    { ...row("2026-09-28", "Fixkosten", 800, "Vermieter"), month: 10 },
    row("2026-10-05", "Einkäufe", 300, "REWE"),
    row("2026-11-05", "Einkäufe", 300, "REWE"),
    row("2026-12-02", "Einkäufe", 250, "REWE"),
    row("2026-12-09", "Einkäufe", 150, "Lieferando"),
    row("2026-12-10", "Einkäufe", -20, "REWE"), // refund
    row("2026-12-11", "Alt", 30, "Kino"),
  ];

  it("sums by the month a booking counts for", () => {
    const o = buildOverview("monate", rows, plan, "2026-12-31", { year: 2026, month: 12 });
    const fix = o.categories.find((c) => c.name === "Fixkosten");
    expect(fix?.values).toEqual([0, 0, 0, 800, 800, 800]);
    expect(o.totals.at(-1)).toBe(800 + 380 + 30);
  });

  it("averages only the periods since the history started", () => {
    const o = buildOverview("monate", rows, plan, "2027-01-02", { year: 2026, month: 12 });
    const shop = o.categories.find((c) => c.name === "Einkäufe");
    expect(shop?.average).toBe(300);
    expect(shop?.changePercent).toBe(27);
    expect(o.selected.running).toBe(false);
  });

  it("keeps a removed category by its booking name, after the plan's", () => {
    const o = buildOverview("monate", rows, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.categories.map((c) => c.name)).toEqual(["Fixkosten", "Einkäufe", "Alt"]);
  });

  it("shows a running period's change only once it is above the average", () => {
    const o = buildOverview("monate", rows, plan, "2026-12-18", { year: 2026, month: 12 });
    expect(o.selected.running).toBe(true);
    expect(o.categories.find((c) => c.name === "Einkäufe")?.changePercent).toBe(27);
    expect(o.categories.find((c) => c.name === "Fixkosten")?.changePercent).toBeNull();
  });

  it("highlights the category furthest above its average, with its merchants", () => {
    const o = buildOverview("monate", rows, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.highlight).toMatchObject({ name: "Einkäufe", amount: 380, average: 300, percent: 27 });
    expect(o.highlight?.merchants).toEqual(["REWE", "Lieferando"]);
  });

  it("does not highlight small or modest overruns", () => {
    const calm = rows.filter((r) => r.merchant !== "Lieferando");
    expect(buildOverview("monate", calm, plan, "2026-12-31", { year: 2026, month: 12 }).highlight).toBeNull();
  });

  it("lists the top merchants of the period with their share", () => {
    const o = buildOverview("monate", rows, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.merchants[0]).toMatchObject({ name: "Vermieter", amount: 800, category: "Fixkosten" });
    expect(o.merchants[1]).toMatchObject({ name: "REWE", amount: 230 });
    expect(o.merchants[1].share).toBe(19);
  });
});

describe("buildCategoryDetail", () => {
  it("compares weeks with the weekly Richtwert", () => {
    const rows = [
      row("2026-12-01", "Einkäufe", 80, "REWE"),
      row("2026-12-08", "Einkäufe", 120, "REWE"),
      row("2026-12-09", "Einkäufe", 40, "Lieferando"),
      row("2026-12-15", "Einkäufe", 30, "REWE"),
    ];
    const d = buildCategoryDetail("wochen", rows, plan[1], "2026-12-18", { year: 2026, month: 12 });
    expect(d.values.slice(-3)).toEqual([80, 160, 30]);
    expect(d.average).toBe(120); // complete weeks since the first booking
    expect(d.estimate).toBe(90);
    expect(d.merchants[0]).toMatchObject({ name: "REWE", amount: 230, perPeriod: 77 });
  });

  it("has no Richtwert line for fixed categories", () => {
    const d = buildCategoryDetail("monate", [], plan[0], "2026-12-18", { year: 2026, month: 12 });
    expect(d.estimate).toBeNull();
    expect(d.average).toBeNull();
  });
});
