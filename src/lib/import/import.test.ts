import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { decodeCsvBytes, ImportFormatError, parseStatement } from "./index";

// Synthetic exports only: made-up names, IBANs with check digits 00.
function fixture(name: string): string {
  const bytes = readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url));
  return decodeCsvBytes(new Uint8Array(bytes));
}

describe("DKB Girokonto", () => {
  const result = parseStatement(fixture("dkb-giro.csv"));

  it("detects the format and the account", () => {
    expect(result.source).toBe("dkb-giro");
    expect(result.account).toBe("DE00120300000000000001");
  });

  it("skips pending rows", () => {
    expect(result.skipped).toEqual([{ line: 6, reason: "pending" }]);
    expect(result.transactions).toHaveLength(5);
  });

  it("normalizes a debit", () => {
    expect(result.transactions[0]).toMatchObject({
      kind: "payment",
      bookingDate: "2026-03-28",
      valueDate: "2026-03-28",
      amountMinor: -8500,
      currency: "EUR",
      counterparty: "Beispiel Stadtwerke",
      counterpartyIban: "DE00500500000000000002",
      purpose: "Abschlag Strom März Kd-Nr. 0000",
      bookingText: "Ausgang",
    });
  });

  it("takes the payer as counterparty for incoming money", () => {
    expect(result.transactions[1]).toMatchObject({
      amountMinor: 245000,
      counterparty: "Muster Arbeitgeber AG",
    });
  });

  it("joins a multi-line purpose into one line", () => {
    expect(result.transactions[4].purpose).toBe("Miete April Wohnung 3 OG");
  });

  it("gives identical rows distinct, stable ids", () => {
    const [, , coffee1, coffee2] = result.transactions;
    expect(coffee1.externalId).not.toBe(coffee2.externalId);
    const again = parseStatement(fixture("dkb-giro.csv"));
    expect(again.transactions.map((t) => t.externalId)).toEqual(
      result.transactions.map((t) => t.externalId),
    );
  });

  it("keeps ids when an overlapping export has fewer rows", () => {
    const text = fixture("dkb-giro.csv");
    const shorter = text.replace(/"28\.03\.26".*\n/, "");
    const ids = parseStatement(shorter).transactions.map((t) => t.externalId);
    expect(ids).toEqual(result.transactions.slice(1).map((t) => t.externalId));
  });
});

describe("DKB Kreditkarte", () => {
  const result = parseStatement(fixture("dkb-card.csv"));

  it("parses booked card rows with the description as counterparty", () => {
    expect(result.source).toBe("dkb-card");
    expect(result.account).toBe("4930 **** **** 0000");
    expect(result.skipped).toEqual([{ line: 6, reason: "pending" }]);
    expect(result.transactions).toHaveLength(3);
    expect(result.transactions[0]).toMatchObject({
      bookingDate: "2026-03-20",
      valueDate: "2026-03-21",
      amountMinor: -11240,
      counterparty: "Muster Hotel London",
      counterpartyIban: null,
      purpose: null,
    });
  });
});

describe("PayPal", () => {
  const result = parseStatement(fixture("paypal.csv"));
  const byId = (code: string) =>
    result.transactions.find((t) => t.externalId === `paypal:${code}`);

  it("keeps completed rows and reports memo and pending ones", () => {
    expect(result.source).toBe("paypal");
    expect(result.transactions).toHaveLength(6);
    expect(result.skipped).toEqual([
      { line: 8, reason: "memo" },
      { line: 9, reason: "not-completed", detail: "Ausstehend" },
    ]);
  });

  it("normalizes a purchase", () => {
    expect(byId("0AA00000AA0000001")).toMatchObject({
      kind: "payment",
      bookingDate: "2026-03-02",
      amountMinor: -4990,
      currency: "EUR",
      counterparty: "Beispiel Shop GmbH",
      purpose: "Wanderschuhe Gr. 39",
      bookingText: "Handyzahlung",
    });
  });

  it("marks bank top-ups as transfers and FX legs as conversions", () => {
    expect(byId("0AA00000AA0000002")?.kind).toBe("transfer");
    expect(byId("0AA00000AA0000005")?.kind).toBe("currency-conversion");
    expect(byId("0AA00000AA0000006")).toMatchObject({
      kind: "currency-conversion",
      amountMinor: -925,
      currency: "EUR",
    });
  });

  it("falls back to the note as purpose", () => {
    expect(byId("0AA00000AA0000003")?.purpose).toBe("Pizza Freitag");
  });

  it("rejects an English export with a clear message", () => {
    const english = '"Date","Time","Name","Gross","Transaction ID","Balance Impact"\n';
    expect(() => parseStatement(english)).toThrow(/Englisch/);
  });
});

describe("parseStatement", () => {
  it("throws ImportFormatError for unknown files", () => {
    expect(() => parseStatement("foo;bar\n1;2\n")).toThrow(ImportFormatError);
  });
});
