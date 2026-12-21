import { describe, expect, it } from "vitest";

import {
  addMonths,
  applySubscriptionChoices,
  detectSubscriptions,
  excludedMerchants,
  isRentText,
  nextOnRhythm,
  subscriptionTotals,
  type Charge,
  type OwnSubscription,
} from "./subscriptions";

const c = (key: string, date: string, cents: number, name = key): Charge => ({ key, name, date, cents });
const TODAY = "2026-12-17";

describe("detectSubscriptions", () => {
  it("finds a monthly charge after three bookings", () => {
    const subs = detectSubscriptions(
      [c("netflix", "2026-10-03", 1399), c("netflix", "2026-11-03", 1399), c("netflix", "2026-12-03", 1399)],
      TODAY,
    );
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ cadence: "monthly", cents: 1399, next: "2027-01-03", since: "2026-10-03", change: null });
  });

  it("needs three monthly bookings", () => {
    expect(detectSubscriptions([c("x", "2026-11-03", 999), c("x", "2026-12-03", 999)], TODAY)).toEqual([]);
  });

  it("ignores weekly shopping and changing amounts", () => {
    const rewe = ["2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29", "2026-12-06"].map((d, i) =>
      c("rewe", d, 2000 + i * 700),
    );
    const restaurant = [c("pizza", "2026-10-05", 2500), c("pizza", "2026-11-04", 6900), c("pizza", "2026-12-06", 1200)];
    expect(detectSubscriptions([...rewe, ...restaurant], TODAY)).toEqual([]);
  });

  it("reports a price change and keeps the run", () => {
    const [sub] = detectSubscriptions(
      [c("spotify", "2026-09-03", 999), c("spotify", "2026-10-03", 999), c("spotify", "2026-11-03", 1099), c("spotify", "2026-12-03", 1099)],
      TODAY,
    );
    expect(sub.change).toEqual({ deltaCents: 100, since: "2026-11-03" });
    expect(sub.count).toBe(4);
  });

  it("drops a subscription that stopped", () => {
    const old = [c("gym", "2026-06-01", 2990), c("gym", "2026-07-01", 2990), c("gym", "2026-08-01", 2990)];
    expect(detectSubscriptions(old, TODAY)).toEqual([]);
  });

  it("finds a yearly charge and spreads it over the months", () => {
    const [sub] = detectSubscriptions([c("adac", "2025-03-10", 16800), c("adac", "2026-03-12", 16800)], TODAY);
    expect(sub).toMatchObject({ cadence: "yearly", monthlyCents: 1400, next: "2027-03-12" });
  });

  it("sorts by cost per month and sums month and year", () => {
    const subs = detectSubscriptions(
      [
        ...["2026-10-03", "2026-11-03", "2026-12-03"].map((d) => c("netflix", d, 1399)),
        ...["2026-10-02", "2026-11-02", "2026-12-02"].map((d) => c("strom", d, 6200)),
        c("adac", "2025-03-10", 16800),
        c("adac", "2026-03-12", 16800),
      ],
      TODAY,
    );
    expect(subs.map((s) => s.key)).toEqual(["strom", "adac", "netflix"]);
    expect(subscriptionTotals(subs)).toEqual({ monthly: 6200 + 1400 + 1399, yearly: 6200 * 12 + 16800 + 1399 * 12 });
  });
});

describe("addMonths", () => {
  it("clamps the day to the month's length", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2024-02-29", 12)).toBe("2025-02-28");
  });
});

const monthly = (key: string, cents: number, name = key) =>
  ["2026-10-03", "2026-11-03", "2026-12-03"].map((d) => c(key, d, cents, name));

describe("rent and installments", () => {
  it("never counts a merchant with a rent or installment charge", () => {
    const rent = monthly("vonovia", 85000).map((x, i) => (i === 2 ? { ...x, excluded: "rent" as const } : x));
    const loan = monthly("jobcenter", 5000).map((x) => ({ ...x, excluded: "installment" as const }));
    const subs = detectSubscriptions([...rent, ...loan, ...monthly("netflix", 1399)], TODAY);
    expect(subs.map((s) => s.key)).toEqual(["netflix"]);
    expect(excludedMerchants([...rent, ...loan]).map((x) => [x.key, x.reason])).toEqual([
      ["jobcenter", "installment"],
      ["vonovia", "rent"],
    ]);
  });

  it("reads rent from a purpose or label", () => {
    expect(isRentText("Miete Dezember")).toBe(true);
    expect(isRentText("KALTMIETE 12/2026")).toBe(true);
    expect(isRentText("Mietwagen Sixt")).toBe(false);
    expect(isRentText("Untermieter")).toBe(false);
    expect(isRentText(null)).toBe(false);
  });
});

describe("nextOnRhythm", () => {
  it("rolls the anchor forward to today or later", () => {
    expect(nextOnRhythm("2026-03-31", "monthly", TODAY)).toBe("2026-12-31");
    expect(nextOnRhythm("2026-03-01", "monthly", TODAY)).toBe("2027-01-01");
    expect(nextOnRhythm("2025-01-15", "yearly", TODAY)).toBe("2027-01-15");
    expect(nextOnRhythm("2027-02-01", "monthly", TODAY)).toBe("2027-02-01");
    expect(nextOnRhythm("2026-12-17", "monthly", TODAY)).toBe("2026-12-17");
  });
});

describe("applySubscriptionChoices", () => {
  const own = (o: Partial<OwnSubscription>): OwnSubscription => ({
    id: "o1",
    name: "Fitnessstudio",
    cadence: "monthly",
    cents: 2990,
    anchor: "2026-11-01",
    merchantKey: null,
    ...o,
  });

  it("hides a detected one and adds own ones, sorted by cost", () => {
    const detected = detectSubscriptions([...monthly("netflix", 1399, "Netflix"), ...monthly("rewe", 5420, "Rewe")], TODAY);
    const list = applySubscriptionChoices(detected, [own({}), own({ id: "o2", name: "ADAC", cadence: "yearly", cents: 9900 })], new Set(["rewe"]), TODAY);
    expect(list.shown.map((s) => [s.key, s.source, s.monthlyCents])).toEqual([
      ["own:o1", "own", 2990],
      ["netflix", "detected", 1399],
      ["own:o2", "own", 825],
    ]);
    expect(list.shown[0].next).toBe("2027-01-01");
    expect(list.hidden.map((s) => s.key)).toEqual(["rewe"]);
  });

  it("drops an own one once the bookings show it", () => {
    const detected = detectSubscriptions(monthly("mcfit", 2990, "McFit"), TODAY);
    const byKey = applySubscriptionChoices(detected, [own({ merchantKey: "mcfit" })], new Set(), TODAY);
    const byName = applySubscriptionChoices(detected, [own({ name: "mcfit " })], new Set(), TODAY);
    expect(byKey.shown.map((s) => s.key)).toEqual(["mcfit"]);
    expect(byName.shown.map((s) => s.key)).toEqual(["mcfit"]);
  });
});
