import { describe, expect, it } from "vitest";

import { bookingsHref, monthRange, monthRangeLabel, parseSearchParams, searchAmount, searchQuery } from "./search-filters";

describe("parseSearchParams / searchQuery", () => {
  it("reads known values and drops unknown ones", () => {
    expect(parseSearchParams({ q: "  rewe ", typ: "out", kat: "Lebensmittel"})).toEqual({
      q: "rewe",
      type: "out",
      category: "lebensmittel",
      months: null,
    });
    expect(parseSearchParams({ typ: "x" })).toEqual({ q: "", type: "all", category: null, months: null });
  });
  it("round-trips without defaults", () => {
    expect(searchQuery({ q: "", type: "all", category: null, months: null })).toBe("");
    expect(searchQuery({ q: "dm drogerie", type: "in", category: null, months: null })).toBe(
      "?q=dm+drogerie&typ=in",
    );
  });
});

describe("month range", () => {
  const oct = { year: 2026, month: 10 };
  const feb = { year: 2027, month: 2 };
  it("reads and writes both ends", () => {
    const f = parseSearchParams({ von: "2026-10", bis: "2027-02"});
    expect(f.months).toEqual({ from: oct, to: feb });
    expect(searchQuery(f)).toBe("?von=2026-10&bis=2027-02");
  });
  it("takes one end as a single month and drops nonsense", () => {
    expect(parseSearchParams({ bis: "2026-10" }).months).toEqual({ from: oct, to: oct });
    expect(parseSearchParams({ von: "2026-13", bis: "x" }).months).toBeNull();
  });
  it("does not mind the order", () => {
    expect(monthRange(feb, oct)).toEqual({ from: oct, to: feb });
  });
  it("names one month, a range and a range across years", () => {
    expect(monthRangeLabel(monthRange(oct, oct))).toBe("Oktober 2026");
    expect(monthRangeLabel(monthRange(oct, { year: 2026, month: 12 }))).toBe("Okt – Dez 2026");
    expect(monthRangeLabel(monthRange(oct, feb))).toBe("Okt 2026 – Feb 2027");
    expect(monthRangeLabel(null)).toBe("Alle Monate");
  });
  it("links to the filtered list", () => {
    expect(bookingsHref({})).toBe("/dashboard/umsaetze/alle");
    expect(bookingsHref({ category: "einkäufe" })).toBe("/dashboard/umsaetze/alle?kat=eink%C3%A4ufe");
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
