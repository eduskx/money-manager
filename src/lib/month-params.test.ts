import { describe, expect, it } from "vitest";

import {
  daysLeftInMonth,
  isMonthPage,
  monthQuery,
  parseMonthParams,
  readMonthQuery,
  withMonth,
} from "./month-params";

const now = new Date(2026, 11, 16); // 16 Dec 2026

describe("parseMonthParams", () => {
  it("reads a valid month", () => {
    expect(parseMonthParams({ y: "2026", m: "3" }, now)).toEqual({ year: 2026, month: 3 });
  });

  it("falls back to the current month for missing or broken values", () => {
    expect(parseMonthParams({}, now)).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParams({ y: "abc", m: "13" }, now)).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParams({ y: "1999", m: "0" }, now)).toEqual({ year: 2026, month: 12 });
    expect(parseMonthParams({ y: "2026.5", m: "2" }, now)).toEqual({ year: 2026, month: 2 });
  });
});

describe("monthQuery", () => {
  it("builds the query string", () => {
    expect(monthQuery({ year: 2027, month: 1 })).toBe("?y=2027&m=1");
  });
});

describe("daysLeftInMonth", () => {
  it("counts today and the remaining days of the current month", () => {
    expect(daysLeftInMonth({ year: 2026, month: 12 }, now)).toBe(16);
    expect(daysLeftInMonth({ year: 2026, month: 12 }, new Date(2026, 11, 31))).toBe(1);
  });

  it("counts every day of a future month", () => {
    expect(daysLeftInMonth({ year: 2027, month: 2 }, now)).toBe(28);
  });

  it("has no days for a past month", () => {
    expect(daysLeftInMonth({ year: 2026, month: 11 }, now)).toBeNull();
    expect(daysLeftInMonth({ year: 2025, month: 12 }, now)).toBeNull();
  });
});

describe("readMonthQuery", () => {
  it("reads a valid month and rejects everything else", () => {
    expect(readMonthQuery({ y: "2026", m: "8" })).toEqual({ year: 2026, month: 8 });
    expect(readMonthQuery({})).toBeNull();
    expect(readMonthQuery({ y: null, m: null })).toBeNull();
    expect(readMonthQuery({ y: "2026", m: "13" })).toBeNull();
    expect(readMonthQuery({ y: "1999", m: "5" })).toBeNull();
  });
});

describe("withMonth", () => {
  const aug = { year: 2026, month: 8 };

  it("adds the month to links that lead to a month page", () => {
    expect(withMonth("/dashboard", aug)).toBe("/dashboard?y=2026&m=8");
    expect(withMonth("/dashboard/verlauf", aug)).toBe("/dashboard/verlauf?y=2026&m=8");
    expect(withMonth("/dashboard/umsaetze", aug)).toBe("/dashboard/umsaetze?y=2026&m=8");
  });

  it("leaves other links and links with a query alone", () => {
    expect(withMonth("/dashboard/sparkonten", aug)).toBe("/dashboard/sparkonten");
    expect(withMonth("/dashboard/vorlage", aug)).toBe("/dashboard/vorlage");
    expect(withMonth("/dashboard/umsaetze?y=2026&m=3", aug)).toBe("/dashboard/umsaetze?y=2026&m=3");
    expect(withMonth("/dashboard", null)).toBe("/dashboard");
  });
});

describe("isMonthPage", () => {
  it("knows the month pages", () => {
    expect(isMonthPage("/dashboard")).toBe(true);
    expect(isMonthPage("/dashboard/umsaetze")).toBe(true);
    expect(isMonthPage("/dashboard/profil")).toBe(false);
    // Has its own month range.
    expect(isMonthPage("/dashboard/umsaetze/alle")).toBe(false);
  });
});
