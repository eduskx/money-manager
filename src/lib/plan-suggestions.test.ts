import { describe, expect, it } from "vitest";

import {
  installmentInText,
  isInstallmentText,
  isSteadyMerchant,
  suggestPlanEntries,
  type PlannedEntry,
  type SuggestionBooking,
} from "@/lib/plan-suggestions";

let seq = 0;
function booking(date: string, euros: number, over: Partial<SuggestionBooking> = {}): SuggestionBooking {
  const key = over.key ?? "muster energie";
  return {
    id: `t${seq++}`,
    key,
    name: key,
    date,
    cents: Math.round(euros * 100),
    counterparty: key,
    purpose: null,
    month: null,
    columnId: null,
    usable: true,
    ...over,
  };
}
const entry = (over: Partial<PlannedEntry>): PlannedEntry => ({
  label: "Anderes",
  matchKey: null,
  installment: false,
  linkedKeys: [],
  ...over,
});
const suggest = (
  bookings: SuggestionBooking[],
  over: { entries?: PlannedEntry[]; hiddenKeys?: Set<string>; today?: string } = {},
) => suggestPlanEntries({ bookings, entries: [], hiddenKeys: new Set(), today: "2026-12-21", ...over });

const monthly = (over: Partial<SuggestionBooking> = {}) => [
  booking("2026-10-05", 80, over),
  booking("2026-11-03", 80, over),
  booking("2026-12-03", 84, over),
];

describe("installmentInText", () => {
  it.each([
    ["Rate 3 von 12", 3, 12],
    ["RATE 03/12 Vertrag 4711", 3, 12],
    ["Ratenzahlung: 3 von 12", 3, 12],
    ["Rate Nr. 3 von 12", 3, 12],
    ["3. Rate von 12", 3, 12],
    ["Handy 3/12 Rate", 3, 12],
    ["Teilzahlung 1/2", 1, 2],
  ])("reads %s", (text, number, count) => {
    expect(installmentInText(text, "2026-12-03")).toEqual({ number, count });
  });

  it.each([
    "Rechnung 3/12",
    "Rate 05/26",
    "Rate 12/2026",
    "Rate 3/12/2026",
    "Rate 5 von 3",
    "Rate 1 von 1",
    "Separate 3/12",
    "Rate Dezember",
    "",
  ])("ignores %s", (text) => {
    expect(installmentInText(text, "2026-12-03")).toBeNull();
  });
});

it("tells installment words from lookalikes", () => {
  expect(isInstallmentText("Darlehen 4711")).toBe(true);
  expect(isInstallmentText("Kreditkarte Dezember")).toBe(false);
  expect(isInstallmentText("Beratung")).toBe(false);
});

it("only a merchant that mostly charges the same is steady", () => {
  expect(isSteadyMerchant(5000, [])).toBe(true);
  expect(isSteadyMerchant(5000, [5000, 5200, 19900])).toBe(true);
  expect(isSteadyMerchant(5000, [5000, 1299, 8999])).toBe(false);
  expect(isSteadyMerchant(899, [899, 899, 5430, 1999])).toBe(false);
});

describe("suggestPlanEntries", () => {
  it("suggests a monthly charge with the newest booking, amount and earliest day", () => {
    const rows = monthly({ columnId: "col" });
    expect(suggest(rows)).toEqual([
      {
        kind: "fixed",
        transactionId: rows[2].id,
        key: "muster energie",
        name: "muster energie",
        cents: 8400,
        repeatMonths: 1,
        dueDay: 3,
        first: { year: 2026, month: 10 },
        installment: null,
        columnId: "col",
        bookings: 3,
      },
    ]);
  });

  it("suggests a yearly charge", () => {
    expect(suggest([booking("2025-12-10", 480), booking("2026-12-10", 495)])).toMatchObject([
      { kind: "fixed", repeatMonths: 12, cents: 49500 },
    ]);
  });

  it("takes one booking when the text names the installment, over the year end", () => {
    const row = booking("2026-12-15", 50, { purpose: "Handy Rate 3 von 6" });
    expect(suggest([row])).toMatchObject([
      { kind: "installment", first: { year: 2026, month: 10 }, installment: { number: 3, count: 6 }, dueDay: 15 },
    ]);
    const jan = booking("2027-01-15", 50, { purpose: "Handy Rate 3 von 6" });
    expect(suggest([jan], { today: "2027-01-20" })).toMatchObject([{ first: { year: 2026, month: 11 } }]);
  });

  it("counts from the month the booking was assigned to", () => {
    const row = booking("2026-12-31", 50, { purpose: "Rate 1 von 6", month: { year: 2027, month: 1 } });
    expect(suggest([row], { today: "2027-01-02" })).toMatchObject([{ first: { year: 2027, month: 1 } }]);
  });

  it("drops finished and stopped installments", () => {
    expect(suggest([booking("2026-12-15", 50, { purpose: "Rate 6 von 6" })])).toEqual([]);
    expect(suggest([booking("2026-09-15", 50, { purpose: "Rate 2 von 6" })])).toEqual([]);
  });

  it("finds an unnumbered installment by its words", () => {
    expect(suggest(monthly({ purpose: "Ratenzahlung Sofa" }))).toMatchObject([
      { kind: "installment", installment: null, first: { year: 2026, month: 10 } },
    ]);
  });

  it("finds a steady amount between other purchases of the merchant", () => {
    const rows = [
      ...["2026-10-05", "2026-11-05", "2026-12-05"].map((d) => booking(d, 8.99, { key: "amazon" })),
      booking("2026-11-20", 54.3, { key: "amazon" }),
      booking("2026-12-12", 19.99, { key: "amazon" }),
    ];
    expect(suggest(rows)).toMatchObject([{ key: "amazon", name: "amazon Fixbetrag", cents: 899, transactionId: rows[2].id }]);
  });

  it("leaves out merchants the plan covers by key, name or linked booking", () => {
    const rows = monthly();
    expect(suggest(rows, { entries: [entry({ matchKey: "muster energie" })] })).toEqual([]);
    expect(suggest(rows, { entries: [entry({ label: "Energie" })] })).toEqual([]);
    expect(suggest(rows, { entries: [entry({ linkedKeys: ["muster energie"] })] })).toEqual([]);
    expect(suggest(rows, { entries: [entry({})] })).toHaveLength(1);
  });

  it("offers an end for a plain entry that is really an installment", () => {
    const row = booking("2026-12-15", 50, { purpose: "Rate 3 von 6" });
    const plain = entry({ matchKey: row.key });
    expect(suggest([row], { entries: [plain] })).toHaveLength(1);
    expect(suggest([row], { entries: [{ ...plain, installment: true }] })).toEqual([]);
  });

  it("respects 'Kein Abo' for fixed amounts, not for installments", () => {
    const hiddenKeys = new Set(["muster energie"]);
    expect(suggest(monthly(), { hiddenKeys })).toEqual([]);
    expect(suggest([booking("2026-12-15", 50, { purpose: "Rate 3 von 6" })], { hiddenKeys })).toHaveLength(1);
  });

  it("uses history before the plan as proof only", () => {
    const [oct, nov, dec] = monthly();
    expect(suggest([{ ...oct, usable: false }, { ...nov, usable: false }, dec])).toHaveLength(1);
    expect(suggest([oct, nov, { ...dec, usable: false }])).toEqual([]);
  });

  it("puts installments first, then the highest amount", () => {
    const rows = [
      ...monthly({ key: "klein" }).map((b) => ({ ...b, cents: 1000 })),
      ...monthly({ key: "gross" }),
      booking("2026-12-15", 5, { key: "handy", purpose: "Rate 3 von 6" }),
    ];
    expect(suggest(rows).map((s) => s.key)).toEqual(["handy", "gross", "klein"]);
  });
});
