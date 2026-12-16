import { describe, expect, it } from "vitest";

import {
  daysBetween,
  findCrossSourceDuplicates,
  pairPaypal,
  type AccountBooking,
  type BankSide,
  type PaypalSide,
} from "./reconcile";

const bank = (id: string, date: string, amountMinor: number, merchant: string | null = null): BankSide => ({
  id,
  date,
  amountMinor,
  merchant,
});

const pp = (
  id: string,
  date: string,
  amountMinor: number,
  kind: PaypalSide["kind"] = "payment",
  merchant: string | null = null,
): PaypalSide => ({ id, date, amountMinor, kind, merchant });

describe("daysBetween", () => {
  it("counts calendar days, across month ends", () => {
    expect(daysBetween("2026-03-30", "2026-04-02")).toBe(3);
    expect(daysBetween("2026-03-02", "2026-03-01")).toBe(-1);
  });
});

describe("pairPaypal", () => {
  it("pairs a debit with the funding row of the purchase (opposite sign)", () => {
    const pairs = pairPaypal(
      [bank("b1", "2026-03-04", -4990)],
      [pp("pay", "2026-03-02", -4990), pp("fund", "2026-03-02", 4990, "transfer")],
    );
    expect(pairs).toEqual([{ bankId: "b1", paypalId: "fund" }]);
  });

  it("falls back to the payment itself when there is no funding row", () => {
    const pairs = pairPaypal([bank("b1", "2026-03-04", -4990)], [pp("pay", "2026-03-02", -4990)]);
    expect(pairs).toEqual([{ bankId: "b1", paypalId: "pay" }]);
  });

  it("pairs refunds: PayPal credit and bank credit", () => {
    const pairs = pairPaypal([bank("b1", "2026-03-10", 1500)], [pp("refund", "2026-03-08", 1500)]);
    expect(pairs).toEqual([{ bankId: "b1", paypalId: "refund" }]);
  });

  it("needs the exact amount and the date window", () => {
    expect(pairPaypal([bank("b1", "2026-03-04", -4990)], [pp("p", "2026-03-02", -4999)])).toEqual([]);
    // Bank more than six days after PayPal.
    expect(pairPaypal([bank("b1", "2026-03-09", -4990)], [pp("p", "2026-03-02", -4990)])).toEqual([]);
    // Bank two days before PayPal.
    expect(pairPaypal([bank("b1", "2026-03-02", -4990)], [pp("p", "2026-03-04", -4990)])).toEqual([]);
    // One day early is fine (time zones, late PayPal booking).
    expect(pairPaypal([bank("b1", "2026-03-03", -4990)], [pp("p", "2026-03-04", -4990)])).toHaveLength(1);
  });

  it("uses every row once: two equal purchases make two pairs", () => {
    const pairs = pairPaypal(
      [bank("b1", "2026-03-03", -999), bank("b2", "2026-03-05", -999)],
      [pp("p1", "2026-03-02", -999), pp("p2", "2026-03-04", -999)],
    );
    expect(pairs).toHaveLength(2);
    expect(new Set(pairs.map((p) => p.paypalId))).toEqual(new Set(["p1", "p2"]));
  });

  it("prefers the matching merchant over the closer date", () => {
    const pairs = pairPaypal(
      [bank("b1", "2026-03-05", -999, "spotify")],
      [pp("other", "2026-03-05", -999, "payment", "netflix"), pp("spot", "2026-03-02", -999, "payment", "spotify")],
    );
    expect(pairs).toEqual([{ bankId: "b1", paypalId: "spot" }]);
  });

  it("does not pair zero amounts", () => {
    expect(pairPaypal([bank("b1", "2026-03-02", 0)], [pp("p", "2026-03-02", 0)])).toEqual([]);
  });
});

describe("findCrossSourceDuplicates", () => {
  const IBAN = "DE00 1203 0000 0000 0000 01";
  const row = (id: string, date: string, amountMinor: number, account = IBAN): AccountBooking => ({
    id,
    account,
    date,
    amountMinor,
    currency: "EUR",
  });
  const covered = new Map([["DE00120300000000000001", { from: "2026-03-10", to: "2026-03-31" }]]);

  it("finds bookings the other source holds, IBAN compared without spaces", () => {
    const dupes = findCrossSourceDuplicates(
      [row("csv1", "2026-03-12", -320), row("csv2", "2026-03-13", -8500)],
      [row("sync1", "2026-03-12", -320, "DE00120300000000000001")],
      covered,
    );
    expect(dupes).toEqual(new Set(["csv1"]));
  });

  it("keeps two equal coffees when the other source has only one", () => {
    const dupes = findCrossSourceDuplicates(
      [row("c1", "2026-03-26", -320), row("c2", "2026-03-26", -320)],
      [row("s1", "2026-03-26", -320)],
      covered,
    );
    expect(dupes.size).toBe(1);
  });

  it("allows one day between booking dates, exact dates first", () => {
    const dupes = findCrossSourceDuplicates(
      [row("c1", "2026-03-15", -500), row("c2", "2026-03-16", -500)],
      [row("s1", "2026-03-16", -500)],
      covered,
    );
    expect(dupes).toEqual(new Set(["c2"]));
    expect(
      findCrossSourceDuplicates([row("c1", "2026-03-14", -500)], [row("s1", "2026-03-16", -500)], covered).size,
    ).toBe(0);
  });

  it("ignores bookings outside what the other source covers, and other accounts", () => {
    expect(
      findCrossSourceDuplicates([row("c1", "2026-03-09", -500)], [row("s1", "2026-03-10", -500)], covered).size,
    ).toBe(0);
    expect(
      findCrossSourceDuplicates(
        [row("c1", "2026-03-12", -500, "DE99 0000")],
        [row("s1", "2026-03-12", -500)],
        covered,
      ).size,
    ).toBe(0);
  });
});
