import { describe, expect, it } from "vitest";

import {
  buildCategoryDetail,
  buildOverview,
  categoryBreakdown,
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
  return {
    date,
    year,
    month,
    category,
    amount,
    merchant,
    merchantKey: merchant?.toLowerCase() ?? null,
    merchantPage: merchant?.toLowerCase() ?? null,
    fixed: category === "Fixkosten",
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

describe("categoryBreakdown", () => {
  const text = (...categories: [string, number][]) =>
    categoryBreakdown(categories.map(([name, amount]) => ({ name, amount })))?.replaceAll("\u00a0", " ");

  it("names the amount per category", () => {
    expect(text(["Weihnachten", 80], ["Luxus", 44.6], ["Raten", 20])).toBe(
      "80 € für Weihnachten • 45 € für Luxus • 20 € für Raten",
    );
  });

  it("shows only the name for a single category", () => {
    expect(text(["Einkäufe", 230])).toBe("Einkäufe");
    expect(text(["Einkäufe", 230], ["Luxus", 0.3])).toBe("Einkäufe");
    expect(text()).toBeUndefined();
  });

  it("keeps a refund visible", () => {
    expect(text(["Luxus", 50], ["Raten", -10])).toBe("50 € für Luxus • -10 € für Raten");
  });
});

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
    const months = periodsOf("2026-12-18", { year: 2027, month: 3 });
    expect(months.map((p) => p.key)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(months.at(-1)?.running).toBe(true);
    expect(periodsOf("2026-12-18", { year: 2026, month: 2 }).map((p) => p.label)).toEqual([
      "Sep",
      "Okt",
      "Nov",
      "Dez",
      "Jan",
      "Feb",
    ]);
  });

  it("lists the chosen range of months", () => {
    const sel = { year: 2026, month: 12 };
    expect(periodsOf("2026-12-18", sel, "3m").map((p) => p.label)).toEqual(["Okt", "Nov", "Dez"]);
    const year = periodsOf("2026-12-18", sel, "12m");
    expect(year).toHaveLength(12);
    expect(year[0].key).toBe("2026-01");
  });

  it("lists eight Monday weeks ending with the running one", () => {
    const weeks = periodsOf("2026-12-18", { year: 2026, month: 12 }, "8w");
    expect(weeks).toHaveLength(8);
    expect(weeks.at(-1)).toEqual({ key: "2026-12-14", label: "51", running: true });
    expect(weeks[0].key).toBe("2026-10-26");
  });

  it("lists four weeks ending with the running one", () => {
    const weeks = periodsOf("2026-12-18", { year: 2026, month: 12 }, "4w");
    expect(weeks.map((p) => p.key)).toEqual(["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"]);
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
    const o = buildOverview(rows, plan, "2026-12-31", { year: 2026, month: 12 });
    const fix = o.categories.find((c) => c.name === "Fixkosten");
    expect(fix?.values).toEqual([0, 0, 0, 800, 800, 800]);
    expect(o.totals.at(-1)).toBe(800 + 380 + 30);
  });

  it("averages only the periods since the history started", () => {
    const o = buildOverview(rows, plan, "2027-01-02", { year: 2026, month: 12 });
    const shop = o.categories.find((c) => c.name === "Einkäufe");
    expect(shop?.average).toBe(300);
    expect(shop?.changePercent).toBe(27);
    expect(o.selected.running).toBe(false);
  });

  it("keeps a removed category by its booking name, after the plan's", () => {
    const o = buildOverview(rows, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.categories.map((c) => c.name)).toEqual(["Fixkosten", "Einkäufe", "Alt"]);
  });

  it("shows a running period's change only once it is above the average", () => {
    const o = buildOverview(rows, plan, "2026-12-18", { year: 2026, month: 12 });
    expect(o.selected.running).toBe(true);
    expect(o.categories.find((c) => c.name === "Einkäufe")?.changePercent).toBe(27);
    expect(o.categories.find((c) => c.name === "Fixkosten")?.changePercent).toBeNull();
  });

  it("highlights the category furthest above its average, with its merchants", () => {
    const o = buildOverview(rows, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.highlight).toMatchObject({ name: "Einkäufe", amount: 380, average: 300, percent: 27 });
    expect(o.highlight?.merchants).toEqual(["REWE", "Lieferando"]);
  });

  it("does not highlight small or modest overruns", () => {
    const calm = rows.filter((r) => r.merchant !== "Lieferando");
    expect(buildOverview(calm, plan, "2026-12-31", { year: 2026, month: 12 }).highlight).toBeNull();
  });

  it("lists the top merchants of the period without Fixkosten bookings", () => {
    const o = buildOverview(rows, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.merchants.map((m) => m.name)).toEqual(["REWE", "Lieferando", "Kino"]);
    // Share of the variable spending (380 + 30), not of the rent.
    expect(o.merchants[0]).toMatchObject({ amount: 230, share: 56 });
  });

  it("judges Fixkosten per booking, not per merchant", () => {
    const amazon = [
      { ...row("2026-12-03", "Fixkosten", 9, "Amazon"), fixed: true },
      row("2026-12-05", "Einkäufe", 60, "Amazon"),
    ];
    const o = buildOverview(amazon, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.merchants).toEqual([expect.objectContaining({ name: "Amazon", amount: 60, share: 100 })]);
  });

  it("breaks a merchant down by category, most first", () => {
    const amazon = [
      row("2026-12-03", "Raten", 20, "Amazon"),
      row("2026-12-05", "Weihnachten", 50, "Amazon"),
      row("2026-12-06", "Luxus", 45, "Amazon"),
      row("2026-12-09", "weihnachten", 30, "Amazon"),
      row("2026-11-09", "Einkäufe", 99, "Amazon"),
    ];
    const o = buildOverview(amazon, plan, "2026-12-31", { year: 2026, month: 12 });
    expect(o.merchants[0].categories).toEqual([
      { name: "Weihnachten", amount: 80 },
      { name: "Luxus", amount: 45 },
      { name: "Raten", amount: 20 },
    ]);
  });

  it("averages every earlier month of the range", () => {
    const year = [3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => row(`2026-${String(m).padStart(2, "0")}-05`, "Einkäufe", 100));
    const o12 = buildOverview([...year, ...rows], plan, "2027-01-02", { year: 2026, month: 12 }, "12m");
    // March to November: 100 € each, plus REWE's 300 € in October and November.
    expect(o12.periods).toHaveLength(12);
    expect(o12.categories.find((c) => c.name === "Einkäufe")?.average).toBe(round((9 * 100 + 600) / 9));
    const o3 = buildOverview([...year, ...rows], plan, "2027-01-02", { year: 2026, month: 12 }, "3m");
    expect(o3.categories.find((c) => c.name === "Einkäufe")?.average).toBe(400);
  });
});

describe("week ranges", () => {
  const weekly = ["2026-11-17", "2026-11-24", "2026-12-01", "2026-12-08"];
  const rows = [
    ...weekly.map((d, i) => row(d, "Einkäufe", [100, 60, 60, 60][i], "REWE")),
    row("2026-12-15", "Einkäufe", 90, "REWE"),
  ];
  const average = (range: "4w" | "8w") =>
    buildOverview(rows, plan, "2026-12-18", { year: 2026, month: 12 }, range).average;

  it("compares with the shown weeks before, at most four", () => {
    expect(average("4w")).toBe(60);
    expect(average("8w")).toBe(70);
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
    const d = buildCategoryDetail(rows, plan[1], "2026-12-18", { year: 2026, month: 12 }, "4w");
    expect(d.values.slice(-3)).toEqual([80, 160, 30]);
    expect(d.average).toBe(120); // complete weeks since the first booking
    expect(d.estimate).toBe(90);
    expect(d.merchants[0]).toMatchObject({ name: "REWE", amount: 230, perPeriod: 77 });
  });

  it("follows the chosen range", () => {
    const d = buildCategoryDetail([], plan[1], "2026-12-18", { year: 2026, month: 12 }, "12m");
    expect(d.periods).toHaveLength(12);
  });

  it("has no Richtwert line for fixed categories", () => {
    const d = buildCategoryDetail([], plan[0], "2026-12-18", { year: 2026, month: 12 });
    expect(d.estimate).toBeNull();
    expect(d.average).toBeNull();
  });
});
