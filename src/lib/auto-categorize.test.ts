import { describe, expect, it } from "vitest";

import { labelMatches, matchPlan, planStart, type PlanEntry } from "./auto-categorize";

const plan: PlanEntry[] = [
  { label: "Gehalt", amount: 2800, section: "INCOME", columnName: null },
  { label: "Miete", amount: 850, section: "EXPENSE", columnName: "Fixkosten" },
  { label: "Strom", amount: 65, section: "EXPENSE", columnName: "Fixkosten" },
  { label: "Netflix", amount: 13.99, section: "EXPENSE", columnName: "Abos" },
  { label: "Handy", amount: 25, section: "EXPENSE", columnName: "Fixkosten" },
  { label: "Lebensmittel", amount: 400, section: "EXPENSE", columnName: "Essen" },
  { label: "Tagesgeld", amount: 200, section: "RUECKLAGE", columnName: null },
];

const tx = (counterparty: string | null, amount: number, purpose: string | null = null) => ({
  counterparty,
  purpose,
  amount,
});

describe("labelMatches", () => {
  const text = (s: string) => s.toLowerCase().split(" ");

  it("matches whole words and long word starts", () => {
    expect(labelMatches("Miete", text("miete dezember"))).toBe(true);
    expect(labelMatches("Strom", text("stromabschlag januar"))).toBe(true);
  });

  it("needs a whole word for short labels", () => {
    expect(labelMatches("Auto", text("automat bahnhof"))).toBe(false);
    expect(labelMatches("Auto", text("auto werkstatt"))).toBe(true);
  });

  it("needs every label word", () => {
    expect(labelMatches("Deutsche Bahn", text("deutsche bank"))).toBe(false);
  });
});

describe("matchPlan", () => {
  it("finds the column by label in counterparty or purpose", () => {
    expect(matchPlan(tx("NETFLIX.COM", -13.99), plan)).toEqual({
      ignore: false,
      section: "EXPENSE",
      columnName: "Abos",
    });
    expect(matchPlan(tx("Hausverwaltung Muster", -850, "Miete Dezember"), plan)).toMatchObject({
      columnName: "Fixkosten",
    });
    expect(matchPlan(tx("Stadtwerke", -70, "Stromabschlag"), plan)).toMatchObject({
      columnName: "Fixkosten",
    });
  });

  it("falls back to a unique exact amount from 10 €", () => {
    expect(matchPlan(tx("Vodafone GmbH", -25), plan)).toMatchObject({ columnName: "Fixkosten" });
    expect(matchPlan(tx("Sparkonto", -200), plan)).toEqual({ ignore: false, section: "RUECKLAGE" });
  });

  it("ignores small or ambiguous amounts", () => {
    const cheap: PlanEntry[] = [{ label: "Kaffee", amount: 3.5, section: "EXPENSE", columnName: "Essen" }];
    expect(matchPlan(tx("Bäckerei", -3.5), cheap)).toBeNull();
    const twice: PlanEntry[] = [
      { label: "Gym", amount: 30, section: "EXPENSE", columnName: "Sport" },
      { label: "Zeitung", amount: 30, section: "EXPENSE", columnName: "Abos" },
    ];
    expect(matchPlan(tx("Unbekannt", -30), twice)).toBeNull();
  });

  it("accepts two equal amounts in the same column", () => {
    const same: PlanEntry[] = [
      { label: "Strom", amount: 30, section: "EXPENSE", columnName: "Fixkosten" },
      { label: "Gas", amount: 30, section: "EXPENSE", columnName: "Fixkosten" },
    ];
    expect(matchPlan(tx("Stadtwerke", -30), same)).toMatchObject({ columnName: "Fixkosten" });
  });

  it("refuses labels that point to different columns", () => {
    const split: PlanEntry[] = [
      { label: "Amazon", amount: 10, section: "EXPENSE", columnName: "Abos" },
      { label: "Amazon", amount: 50, section: "EXPENSE", columnName: "Shopping" },
    ];
    expect(matchPlan(tx("Amazon", -23), split)).toBeNull();
  });

  it("does not match a merchant against a category name", () => {
    expect(matchPlan(tx("REWE Markt GmbH", -43.17), plan)).toBeNull();
  });

  it("matches income by label or by a close big amount", () => {
    expect(matchPlan(tx("Arbeitgeber AG", 2650, "Gehalt 12/2026"), plan)).toEqual({
      ignore: false,
      section: "INCOME",
    });
    expect(matchPlan(tx("Arbeitgeber AG", 2900), plan)).toEqual({ ignore: false, section: "INCOME" });
    expect(matchPlan(tx("Max Muster", 20), plan)).toBeNull();
    expect(matchPlan(tx("Arbeitgeber AG", 1500), plan)).toBeNull();
  });

  it("never sends money in to an expense or money out to income", () => {
    expect(matchPlan(tx("Netflix", 13.99), plan)).toBeNull();
    expect(matchPlan(tx("Gehalt Rückbuchung", -2800), plan)).toBeNull();
  });
});

describe("planStart", () => {
  it("is the first day of the earliest month", () => {
    expect(planStart([])).toBeNull();
    expect(
      planStart([
        { year: 2026, month: 11 },
        { year: 2026, month: 3 },
        { year: 2027, month: 1 },
      ])?.toISOString(),
    ).toBe("2026-03-01T00:00:00.000Z");
  });
});

describe("matchPlan with a learned sender", () => {
  it("places a booking by the sender an entry learned, before label and amount", () => {
    const plan = [
      { label: "Gehalt", amount: 2365.77, section: "INCOME" as const, columnName: null, matchKey: "muster moebel" },
    ];
    expect(matchPlan({ counterparty: "Muster Moebel GmbH", purpose: "Lohn", amount: 1800, key: "muster moebel" }, plan)).toEqual({
      ignore: false,
      section: "INCOME",
    });
    expect(matchPlan({ counterparty: "Andere GmbH", purpose: "Lohn", amount: 1800, key: "andere" }, plan)).toBeNull();
  });
});
