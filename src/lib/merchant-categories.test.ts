import { describe, expect, it } from "vitest";

import { columnForMerchant } from "./merchant-categories";
import { merchantKey } from "./transaction-rules";

const cols = (...names: string[]) => names.map((name, i) => ({ id: `c${i}`, name }));
const pick = (counterparty: string, columns: { id: string; name: string }[], purpose: string | null = null) =>
  columnForMerchant(merchantKey(counterparty, purpose), columns)?.name ?? null;

describe("columnForMerchant", () => {
  const mine = cols("Fixkosten", "Essen", "Abos", "Freizeit", "Mobilität");

  it("puts supermarkets into the food column", () => {
    expect(pick("REWE Markt GmbH", mine)).toBe("Essen");
    expect(pick("LIDL DIENSTL GIR", mine)).toBe("Essen");
    expect(pick("ALDI SUED", mine)).toBe("Essen");
  });

  it("knows subscriptions, transport and contracts", () => {
    expect(pick("NETFLIX.COM", mine)).toBe("Abos");
    expect(pick("Spotify AB", mine)).toBe("Abos");
    expect(pick("DB Vertrieb GmbH", mine)).toBe("Mobilität");
    expect(pick("ARAL Tankstelle", mine)).toBe("Mobilität");
    expect(pick("Vodafone GmbH", mine)).toBe("Fixkosten");
  });

  it("never guesses marketplaces: they sell every category", () => {
    const edu = cols("Fixkosten", "Einkäufe / Essen / Leben", "Luxus", "Weihnachten");
    expect(pick("AMAZON EU S.A R.L., NIEDERLASSUNG DEUTSCHLAND", edu)).toBeNull();
    expect(pick("AMAZON PAYMENTS EUROPE S.C.A.", edu)).toBeNull();
    expect(pick("eBay GmbH", cols("Shopping"))).toBeNull();
    expect(pick("OTTO GmbH", cols("Einkauf"))).toBeNull();
  });

  it("reads the merchant behind PayPal", () => {
    expect(pick("PayPal Europe S.a.r.l. et Cie S.C.A", mine, "123 Ihr Einkauf bei Spotify AB")).toBe("Abos");
  });

  it("prefers the more specific column name", () => {
    expect(pick("REWE", cols("Lebensmittel", "Essen gehen"))).toBe("Lebensmittel");
    expect(pick("Lieferando", cols("Lebensmittel", "Essen gehen"))).toBe("Essen gehen");
  });

  it("stays out when no or several columns fit", () => {
    expect(pick("REWE", cols("Fixkosten", "Sonstiges"))).toBeNull();
    expect(pick("REWE", cols("Essen Edu", "Essen Pia"))).toBeNull();
    expect(pick("Bäckerei Schmidt", mine)).toBeNull();
  });

  it("does not mistake a longer name for a short merchant", () => {
    expect(pick("DBV Versicherung", cols("Mobilität", "Versicherung"))).toBeNull();
    expect(pick("Amazon Prime", mine)).toBe("Abos");
  });
});
