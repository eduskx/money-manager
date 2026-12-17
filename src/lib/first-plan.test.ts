import { describe, expect, it } from "vitest";

import { parseFirstPlan } from "./first-plan";

const form = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

describe("parseFirstPlan", () => {
  it("reads income and the chosen categories with their budgets", () => {
    expect(
      parseFirstPlan(form({ income: "2.400,50", "cat-0": "on", "cat-1": "on", "limit-1": "=300+50" })),
    ).toEqual({
      income: 2400.5,
      categories: [
        { name: "Fixkosten", budgetLimit: null },
        { name: "Lebensmittel", budgetLimit: 350 },
      ],
    });
  });

  it("ignores a budget for Fixkosten and treats 0 as no budget", () => {
    expect(parseFirstPlan(form({ income: "100", "cat-0": "on", "limit-0": "500", "cat-2": "on", "limit-2": "0" }))).toEqual({
      income: 100,
      categories: [
        { name: "Fixkosten", budgetLimit: null },
        { name: "Freizeit", budgetLimit: null },
      ],
    });
  });

  it("reads a dot as thousands separator", () => {
    expect(parseFirstPlan(form({ income: "2.400", "cat-0": "on" }))).toMatchObject({ income: 2400 });
    expect(parseFirstPlan(form({ income: "1.250.000", "cat-0": "on" }))).toMatchObject({ field: "income" });
    expect(parseFirstPlan(form({ income: "12.5", "cat-0": "on" }))).toMatchObject({ income: 12.5 });
  });

  it("needs an income above zero", () => {
    expect(parseFirstPlan(form({ "cat-0": "on" }))).toMatchObject({ status: "error", field: "income" });
    expect(parseFirstPlan(form({ income: "0", "cat-0": "on" }))).toMatchObject({ field: "income" });
    expect(parseFirstPlan(form({ income: "abc", "cat-0": "on" }))).toMatchObject({ field: "income" });
  });

  it("needs at least one category and rejects invalid budgets", () => {
    expect(parseFirstPlan(form({ income: "100" }))).toMatchObject({ field: "categories" });
    expect(parseFirstPlan(form({ income: "100", "cat-1": "on", "limit-1": "-5" }))).toMatchObject({ field: "limit" });
  });
});
