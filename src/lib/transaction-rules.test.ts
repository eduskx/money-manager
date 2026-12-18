import { describe, expect, it } from "vitest";

import {
  actualAmount,
  findColumnByName,
  merchantKey,
  monthOfIsoDate,
  normalizeMerchant,
  resolveTarget,
  ruleTarget,
} from "./transaction-rules";

describe("normalizeMerchant", () => {
  it("drops legal forms, store words and numbers", () => {
    expect(normalizeMerchant("REWE Markt GmbH")).toBe("rewe");
    expect(normalizeMerchant("REWE SAGT DANKE 4711")).toBe("rewe");
    expect(normalizeMerchant("Muster Supermarkt GmbH")).toBe("muster supermarkt");
  });

  it("keeps two words, so similar names stay apart", () => {
    expect(normalizeMerchant("Deutsche Bahn")).toBe("deutsche bahn");
    expect(normalizeMerchant("Deutsche Bank AG")).toBe("deutsche bank");
    expect(normalizeMerchant("Beispiel Stadtwerke Nord Süd")).toBe("beispiel stadtwerke");
  });

  it("folds umlauts, ß and punctuation", () => {
    expect(normalizeMerchant("Café Beispiel")).toBe("cafe beispiel");
    expect(normalizeMerchant("Bäckerei Groß")).toBe("backerei gross");
    expect(normalizeMerchant("DM-Drogerie Markt")).toBe("dm drogerie");
  });

  it("returns null when nothing meaningful is left", () => {
    expect(normalizeMerchant(null)).toBeNull();
    expect(normalizeMerchant("")).toBeNull();
    expect(normalizeMerchant("GmbH 123 / AG")).toBeNull();
  });
});

describe("merchantKey", () => {
  it("uses the counterparty for normal payments", () => {
    expect(merchantKey("REWE Markt GmbH", "Kartenzahlung")).toBe("rewe");
  });

  it("takes the merchant from the purpose for PayPal debits", () => {
    expect(
      merchantKey("PayPal Europe S.a.r.l. et Cie S.C.A", "1040 PP.4711.PP . Beispiel Shop, Ihr Einkauf bei Beispiel Shop"),
    ).toBe("beispiel shop");
  });

  it("learns nothing from a payment service without a merchant", () => {
    expect(merchantKey("PayPal Europe S.a.r.l. et Cie S.C.A", "Abbuchung")).toBeNull();
    expect(merchantKey("Klarna Bank AB", null)).toBeNull();
  });
});

describe("monthOfIsoDate", () => {
  it("reads year and month", () => {
    expect(monthOfIsoDate("2026-03-27")).toEqual({ year: 2026, month: 3 });
  });
});

describe("findColumnByName", () => {
  const columns = [
    { id: "a", name: "Fixkosten" },
    { id: "b", name: " Essen / Leben " },
  ];

  it("ignores case and surrounding spaces", () => {
    expect(findColumnByName(columns, "fixkosten")?.id).toBe("a");
    expect(findColumnByName(columns, "essen / leben")?.id).toBe("b");
    expect(findColumnByName(columns, "Freizeit")).toBeNull();
  });
});

describe("resolveTarget", () => {
  const columns = [{ id: "c1", name: "Lebensmittel" }];

  it("finds the column by name in the month", () => {
    expect(resolveTarget({ ignore: false, section: "EXPENSE", columnName: "Lebensmittel" }, columns)).toEqual({
      ignored: false,
      section: "EXPENSE",
      columnId: "c1",
    });
  });

  it("returns null when the month has no such column", () => {
    expect(resolveTarget({ ignore: false, section: "EXPENSE", columnName: "Freizeit" }, columns)).toBeNull();
  });

  it("needs no column for income, savings and ignore", () => {
    expect(resolveTarget({ ignore: false, section: "INCOME" }, [])).toEqual({
      ignored: false,
      section: "INCOME",
      columnId: null,
    });
    expect(resolveTarget({ ignore: true }, [])).toEqual({ ignored: true });
  });
});

describe("ruleTarget", () => {
  it("turns stored rows into targets", () => {
    expect(ruleTarget({ ignore: true, section: null, columnName: null })).toEqual({ ignore: true });
    expect(ruleTarget({ ignore: false, section: "EXPENSE", columnName: "Fixkosten" })).toEqual({
      ignore: false,
      section: "EXPENSE",
      columnName: "Fixkosten",
    });
    expect(ruleTarget({ ignore: false, section: "RUECKLAGE", columnName: null })).toEqual({
      ignore: false,
      section: "RUECKLAGE",
    });
  });

  it("skips rows that make no sense", () => {
    expect(ruleTarget({ ignore: false, section: "EXPENSE", columnName: null })).toBeNull();
    expect(ruleTarget({ ignore: false, section: null, columnName: null })).toBeNull();
  });
});

describe("actualAmount", () => {
  it("counts spending positive and refunds negative", () => {
    expect(actualAmount("EXPENSE", -12.5)).toBe(12.5);
    expect(actualAmount("EXPENSE", 5)).toBe(-5);
    expect(actualAmount("RUECKLAGE", -100)).toBe(100);
    expect(actualAmount("INCOME", 2450)).toBe(2450);
  });
});

describe("displayName", () => {
  it("shows the merchant behind a PayPal debit", async () => {
    const { displayName } = await import("./transaction-rules");
    expect(displayName("PayPal Europe S.a.r.l. et Cie S.C.A", "1040 PP.4711.PP . Shop, Ihr Einkauf bei Beispiel Shop")).toBe("Beispiel Shop");
    expect(displayName("PayPal Europe S.a.r.l. et Cie S.C.A", "Abbuchung")).toBe("PayPal Europe S.a.r.l. et Cie S.C.A");
    expect(displayName("REWE Markt GmbH", null)).toBe("REWE Markt GmbH");
    expect(displayName(null, null)).toBeNull();
  });
});

describe("closestColumnByAmount", () => {
  it("picks the column with the most similar typical amount", async () => {
    const { closestColumnByAmount } = await import("./transaction-rules");
    const history = new Map([
      ["fixkosten", [-890, -62, -13.99, -10.99]],
      ["essen", [-48.2, -23.75, -31.4]],
    ]);
    expect(closestColumnByAmount(-4.8, history)).toBe("essen");
    expect(closestColumnByAmount(-950, history)).toBe("fixkosten");
    expect(closestColumnByAmount(-10, new Map())).toBeNull();
  });
});

describe("own merchant names", () => {
  const PAYPAL = "PayPal Europe S.a.r.l. et Cie S.C.A";

  it("keys a PayPal debit without a shop by the counterparty", async () => {
    const { merchantNameKey } = await import("./transaction-rules");
    expect(merchantNameKey(PAYPAL, "Abbuchung")).toBe("paypal europe");
    expect(merchantNameKey(PAYPAL, "Ihr Einkauf bei Beispiel Shop")).toBe("beispiel shop");
    expect(merchantNameKey("REWE SAGT DANKE 4711", null)).toBe("rewe");
    expect(merchantNameKey(null, "Bargeld")).toBeNull();
  });

  it("shows the own name for every spelling of the merchant", async () => {
    const { transactionTitle } = await import("./transaction-rules");
    const names = new Map([["rewe", "Rewe"], ["paypal europe", "PayPal"]]);
    const row = (counterparty: string | null, purpose: string | null = null) => ({ counterparty, purpose, bookingText: "Lastschrift" });
    expect(transactionTitle(row("REWE SAGT DANKE 4711"), names)).toBe("Rewe");
    expect(transactionTitle(row("REWE Markt GmbH"), names)).toBe("Rewe");
    expect(transactionTitle(row(PAYPAL, "Abbuchung"), names)).toBe("PayPal");
    // The shop behind PayPal keeps its own key.
    expect(transactionTitle(row(PAYPAL, "Ihr Einkauf bei Beispiel Shop"), names)).toBe("Beispiel Shop");
    expect(transactionTitle(row("Arbeitgeber GmbH"), names)).toBe("Arbeitgeber GmbH");
    expect(transactionTitle(row(null), names)).toBe("Lastschrift");
  });

  it("cleans a typed name and refuses an overlong one", async () => {
    const { cleanMerchantName, MAX_MERCHANT_NAME } = await import("./transaction-rules");
    expect(cleanMerchantName("  Domino's   Pizza ")).toBe("Domino's Pizza");
    expect(cleanMerchantName("   ")).toBeNull();
    expect(cleanMerchantName("x".repeat(MAX_MERCHANT_NAME + 1))).toBeNull();
  });
});
