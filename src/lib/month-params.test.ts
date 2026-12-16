import { describe, expect, it } from "vitest";

import { daysLeftInMonth, monthQuery, parseMonthParams } from "./month-params";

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
