import { describe, expect, it } from "vitest";

import { parseSearchParams, periodRange, searchAmount, searchQuery } from "./search-filters";

describe("parseSearchParams / searchQuery", () => {
  it("reads known values and drops unknown ones", () => {
    expect(parseSearchParams({ q: "  rewe ", typ: "out", kat: "Lebensmittel", zeit: "3m" })).toEqual({
      q: "rewe",
      type: "out",
      category: "lebensmittel",
      period: "3m",
    });
    expect(parseSearchParams({ typ: "x", zeit: "y" })).toEqual({ q: "", type: "all", category: null, period: "all" });
  });
  it("round-trips without defaults", () => {
    expect(searchQuery({ q: "", type: "all", category: null, period: "all" })).toBe("");
    expect(searchQuery({ q: "dm drogerie", type: "in", category: null, period: "year" })).toBe(
      "?q=dm+drogerie&typ=in&zeit=year",
    );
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
