import { describe, expect, it } from "vitest";

import { balanceLeft } from "./forecast";
import { stillToGo, type StillToGoColumn, type StillToGoInput } from "./still-to-go";

const entry = (id: string, amount: number, dueDay: number | null = null, paid = 0, linked = paid) => ({
  id,
  label: id,
  amount,
  dueDay,
  paid,
  linked,
});

const fixed = (entries: StillToGoColumn["entries"], actual: number): StillToGoColumn => ({
  id: "fix",
  name: "Fixkosten",
  icon: "🔒",
  budgetLimit: null,
  estimateWeekly: null,
  plan: entries.reduce((s, e) => s + e.amount, 0),
  actual,
  entries,
});

const input = (columns: StillToGoColumn[], reserves: Partial<StillToGoInput["reserves"]> = {}): StillToGoInput => ({
  columns,
  reserves: { name: "Rücklagen", icon: "🐷", plan: 0, actual: 0, entries: [], ...reserves },
  month: { year: 2026, month: 12 },
  today: new Date("2026-12-23T00:00:00Z"),
});

/** The number in the hero card for the same month. */
const heroOpen = (i: StillToGoInput) =>
  balanceLeft({
    balance: 1000,
    held: 0,
    columns: i.columns,
    planRuecklagen: i.reserves.plan,
    actualRuecklagen: i.reserves.actual,
  }).open;

const flat = (i: StillToGoInput) =>
  stillToGo(i).groups.map((g) => [g.key, g.total, g.items.map((x) => `${x.label}: ${x.detail}`.replaceAll("\u00a0", " "))]);

describe("stillToGo", () => {
  it("lists what is open by due day, then the rest, and adds up to the hero", () => {
    const i = input(
      [
        fixed([entry("Internet", 40, 28), entry("Miete", 900, 1, 900), entry("Strom", 84, 20), entry("Verein", 57)], 900),
        {
          ...fixed([], 230),
          id: "food",
          name: "Einkäufe",
          budgetLimit: 300,
          estimateWeekly: 60,
          plan: 300,
          reserved: 120,
          weeksLeft: 2,
        },
        { ...fixed([], 35), id: "fun", name: "Luxus", budgetLimit: 100, plan: 100 },
      ],
      { plan: 280, entries: [entry("Tagesgeld", 200), entry("Urlaub", 80)] },
    );
    expect(flat(i)).toEqual([
      ["dated", 124, ["Strom: fällig am 20. · überfällig", "Internet: am 28. Dez"]],
      ["undated", 57, ["Verein: Fixkosten"]],
      ["reserves", 280, ["Tagesgeld: noch nicht überwiesen", "Urlaub: noch nicht überwiesen"]],
      ["estimates", 185, ["Einkäufe: noch 2 Wochen · 60,00 € pro Woche", "Luxus: 35,00 € von 100,00 € ausgegeben"]],
    ]);
    expect(stillToGo(i).total).toBe(646);
    expect(stillToGo(i).total).toBe(heroOpen(i));
  });

  it("takes off money that is out but belongs to no open entry", () => {
    // 30 € went out without an entry: the hero counts 54 €, not 84 €.
    const i = input([fixed([entry("Strom", 84, 28)], 30)]);
    expect(flat(i)[1]).toEqual(["spent", -30, ["Fixkosten: Umsätze, die zu keinem offenen Eintrag gehören"]]);
    expect(stillToGo(i).total).toBe(54);
    expect(stillToGo(i).total).toBe(heroOpen(i));
  });

  it("still shows an open bill when the category is already over its plan", () => {
    const i = input([fixed([entry("Miete", 900, 1, 950), entry("Internet", 40, 28)], 950)]);
    expect(stillToGo(i).groups.map((g) => [g.key, g.total])).toEqual([["dated", 40], ["spent", -40]]);
    expect(stillToGo(i).total).toBe(0);
  });

  it("keeps a ticked entry in the list until a booking took the money", () => {
    const i = input([fixed([entry("Strom", 84, 20, 84, 0)], 0)]);
    expect(flat(i)).toEqual([["undated", 84, ["Strom: abgehakt, aber noch nicht abgebucht"]]]);
    expect(stillToGo(i).total).toBe(heroOpen(i));
    // Booked without a link: ticked and out, nothing left to list.
    expect(stillToGo(input([fixed([entry("Strom", 84, 20, 84, 0)], 84)])).groups).toEqual([]);
  });

  it("names a refund's rest, a part payment and a bill due today", () => {
    const i = input([fixed([entry("Miete", 900, 1, 900), entry("Strom", 84, 23, 50)], 940)]);
    expect(flat(i)).toEqual([
      ["dated", 34, ["Strom: heute fällig · Rest von 84,00 €"]],
      ["undated", 10, ["Fixkosten: noch eingeplant"]],
    ]);
    expect(stillToGo(i).total).toBe(heroOpen(i));
  });

  it("names a reserve that was deposited by hand but not transferred by the bank", () => {
    const i = input([], { plan: 400, entries: [entry("Tagesgeld", 250, null, 250), entry("ETF", 150)] });
    expect(flat(i)).toEqual([
      ["reserves", 400, ["ETF: noch nicht überwiesen", "Tagesgeld: eingezahlt, Überweisung fehlt noch"]],
    ]);
    expect(stillToGo(i).total).toBe(heroOpen(i));
  });

  it("clamps a due day to the end of a short month", () => {
    const i = { ...input([fixed([entry("Miete", 900, 31)], 0)]), month: { year: 2027, month: 2 }, today: new Date("2027-02-10T00:00:00Z") };
    expect(flat(i)[0][2]).toEqual(["Miete: am 28. Feb"]);
  });
});
