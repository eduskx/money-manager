import { describe, expect, it } from "vitest";

import { monthRange, parseSearchParams, periodRange, searchAmount, searchQuery } from "./search-filters";

describe("parseSearchParams / searchQuery", () => {
  it("reads known values and drops unknown ones", () => {
    expect(parseSearchParams({ q: "  rewe ", typ: "out", kat: "Lebensmittel", zeit: "3m" })).toEqual({
      q: "rewe",
      type: "out",
      category: "lebensmittel",
      period: "3m",
      months: null,
    });
    expect(parseSearchParams({ typ: "x", zeit: "y" })).toEqual({ q: "", type: "all", category: null, period: "all", months: null });
  });
  it("round-trips without defaults", () => {
    expect(searchQuery({ q: "", type: "all", category: null, period: "all", months: null })).toBe("");
    expect(searchQuery({ q: "dm drogerie", type: "in", category: null, period: "year", months: null })).toBe(
      "?q=dm+drogerie&typ=in&zeit=year",
    );
  });
});

describe("month range", () => {
  const oct = { year: 2026, month: 10 };
  const feb = { year: 2027, month: 2 };
  it("reads and writes both ends, in place of the period", () => {
    const f = parseSearchParams({ von: "2026-10", bis: "2027-02", zeit: "3m" });
    expect(f.months).toEqual({ from: oct, to: feb });
    expect(f.period).toBe("all");
    expect(searchQuery(f)).toBe("?von=2026-10&bis=2027-02");
  });
  it("takes one end as a single month and drops nonsense", () => {
    expect(parseSearchParams({ bis: "2026-10" }).months).toEqual({ from: oct, to: oct });
    expect(parseSearchParams({ von: "2026-13", bis: "x" }).months).toBeNull();
  });
  it("does not mind the order", () => {
    expect(monthRange(feb, oct)).toEqual({ from: oct, to: feb });
  });
});

describe("periodRange", () => {
  const today = new Date(Date.UTC(2026, 1, 10));
  it("covers this and the two previous months", () => {
    expect(periodRange("3m", today).from?.toISOString().slice(0, 10)).toBe("2025-12-01");
  });
  it("covers last year", () => {
    const r = periodRange("lastyear", today);
    expect([r.from?.toISOString().slice(0, 10), r.to?.toISOString().slice(0, 10)]).toEqual(["2025-01-01", "2026-01-01"]);
  });
});

describe("searchAmount", () => {
  it("understands German and English amounts", () => {
    expect(searchAmount("13,99")).toBe(13.99);
    expect(searchAmount("13.99 €")).toBe(13.99);
    expect(searchAmount("-890")).toBe(890);
    expect(searchAmount("1.234")).toBe(1234);
    expect(searchAmount("1.234,50")).toBe(1234.5);
  });
  it("is null for words", () => {
    expect(searchAmount("rewe")).toBeNull();
    expect(searchAmount("rewe 12")).toBeNull();
  });
});
