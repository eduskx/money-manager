import { describe, expect, it } from "vitest";

import { mayResort, summarizeMerchant, type MerchantRow } from "./search-merchant";

const row = (over: Partial<MerchantRow> = {}): MerchantRow => ({
  nameKey: "rewe",
  ruleKey: "rewe",
  amount: -10,
  currency: "EUR",
  ignored: false,
  category: "Einkäufe",
  ...over,
});

describe("summarizeMerchant", () => {
  it("summarizes results of one merchant", () => {
    const s = summarizeMerchant([
      row({ amount: -24.17 }),
      row({ amount: -104.26 }),
      row({ amount: -9.95, category: "Luxus" }),
      row({ amount: -7.95 }),
    ]);
    expect(s).toEqual({ key: "rewe", ruleKey: "rewe", averageOut: 36.58, mostlyIn: "Einkäufe" });
  });

  it("needs at least two results of the same merchant", () => {
    expect(summarizeMerchant([row()])).toBeNull();
    expect(summarizeMerchant([row(), row({ nameKey: "edeka", ruleKey: "edeka" })])).toBeNull();
    expect(summarizeMerchant([row({ nameKey: null }), row({ nameKey: null })])).toBeNull();
  });

  it("offers no rule when the rule keys differ or are missing", () => {
    expect(summarizeMerchant([row({ ruleKey: null }), row({ ruleKey: null })])?.ruleKey).toBeNull();
    expect(summarizeMerchant([row(), row({ ruleKey: "rewe markt" })])?.ruleKey).toBeNull();
  });

  it("leaves money in, ignored rows and other currencies out of the average", () => {
    const s = summarizeMerchant([
      row({ amount: 5 }),
      row({ amount: -20 }),
      row({ amount: -99, ignored: true, category: null }),
      row({ amount: -50, currency: "USD" }),
    ]);
    expect(s?.averageOut).toBe(20);
  });

  it("breaks a category tie in favor of the newer booking and may find none", () => {
    expect(summarizeMerchant([row({ category: "Luxus" }), row()])?.mostlyIn).toBe("Luxus");
    expect(summarizeMerchant([row({ category: null }), row({ category: null, amount: 3 })])).toMatchObject({
      mostlyIn: null,
    });
  });
});

describe("mayResort", () => {
  const base = {
    ignored: false,
    monthId: "m",
    section: "EXPENSE" as const,
    columnId: "c",
    ruleId: null,
    autoReason: null,
    split: false,
  };

  it("moves open rows, rule placements and automatic guesses", () => {
    expect(mayResort({ ...base, monthId: null, section: null, columnId: null })).toBe(true);
    expect(mayResort({ ...base, ruleId: "r" })).toBe(true);
    expect(mayResort({ ...base, ruleId: "r", ignored: true, monthId: null, section: null, columnId: null })).toBe(true);
    expect(mayResort({ ...base, autoReason: "PLAN" })).toBe(true);
    expect(mayResort({ ...base, autoReason: "MERCHANT_LIST" })).toBe(true);
  });

  it("keeps decisions by hand and rows with their own logic", () => {
    expect(mayResort(base)).toBe(false);
    expect(mayResort({ ...base, ignored: true, monthId: null, section: null, columnId: null })).toBe(false);
    expect(mayResort({ ...base, section: "INCOME", columnId: null })).toBe(false);
    for (const autoReason of ["BEFORE_PLAN", "OWN_ACCOUNT", "TRANSFER", "REFUND"] as const) {
      expect(mayResort({ ...base, autoReason })).toBe(false);
    }
    expect(mayResort({ ...base, ruleId: "r", split: true })).toBe(false);
  });
});
