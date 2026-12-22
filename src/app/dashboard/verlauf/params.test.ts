import { describe, expect, it } from "vitest";

import { parseRange, rangeHrefs, verlaufHref } from "./params";

const dec = { year: 2026, month: 12 };

describe("parseRange", () => {
  it("reads the range and falls back to 6 months", () => {
    expect(parseRange({ zeit: "4w" })).toBe("4w");
    expect(parseRange({ zeit: "12m" })).toBe("12m");
    expect(parseRange({})).toBe("6m");
    expect(parseRange({ zeit: "99w" })).toBe("6m");
  });

  it("keeps old links working", () => {
    expect(parseRange({ zeit: "wochen" })).toBe("8w");
    expect(parseRange({ monate: "3" })).toBe("3m");
    expect(parseRange({ monate: "7" })).toBe("6m");
  });
});

describe("verlaufHref", () => {
  it("keeps the month for months only, and leaves out the default range", () => {
    expect(verlaufHref(dec)).toBe("/dashboard/verlauf?y=2026&m=12");
    expect(verlaufHref(dec, undefined, "12m")).toBe("/dashboard/verlauf?y=2026&m=12&zeit=12m");
    expect(verlaufHref(dec, "Einkäufe", "4w")).toBe("/dashboard/verlauf/kategorie?zeit=4w&name=Eink%C3%A4ufe");
  });

  it("offers every range from short to long", () => {
    expect(Object.keys(rangeHrefs(dec))).toEqual(["4w", "8w", "3m", "6m", "12m"]);
  });
});
