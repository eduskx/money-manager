import { describe, expect, it } from "vitest";

import {
  accountDeltas,
  accountSubtitle as rawSubtitle,
  formatSignedEuro as rawSigned,
  isSavingsAccountType,
  yearMonthInBerlin,
  type DeltaEntry,
} from "./savings-types";

// Intl puts a no-break space before "€" (it never wraps away from the
// number). The expectations are easier to read with plain spaces.
const plain = (s: string) => s.replace(/\u00a0/g, " ");
const accountSubtitle = (...a: Parameters<typeof rawSubtitle>) => plain(rawSubtitle(...a));
const formatSignedEuro = (v: number) => plain(rawSigned(v));

const now = { year: 2026, month: 12 };
const base = { targetAmount: null, monthDelta: 0, yearDelta: 0, ...now };

describe("formatSignedEuro", () => {
  it("drops cents for whole amounts and keeps them otherwise", () => {
    expect(formatSignedEuro(120)).toBe("+120 €");
    expect(formatSignedEuro(-45.5)).toBe("−45,50 €");
    expect(formatSignedEuro(3000)).toBe("+3.000 €");
  });
});

describe("accountSubtitle", () => {
  it("Tagesgeld: this month first, then this year", () => {
    expect(accountSubtitle({ ...base, type: "TAGESGELD", monthDelta: 120, yearDelta: 900 })).toBe(
      "+120 € im Dez.",
    );
    expect(accountSubtitle({ ...base, type: "TAGESGELD", yearDelta: 900 })).toBe("+900 € in 2026");
    expect(accountSubtitle({ ...base, type: "TAGESGELD" })).toBe("Keine Bewegung in 2026");
  });

  it("Depot: deposits only, never a performance figure", () => {
    expect(accountSubtitle({ ...base, type: "DEPOT", yearDelta: 1800 })).toBe(
      "eingezahlt · +1.800 € in 2026",
    );
    expect(accountSubtitle({ ...base, type: "DEPOT" })).toBe("eingezahlt");
  });

  it("Sparziel: the target, or a hint when none is set", () => {
    expect(accountSubtitle({ ...base, type: "GOAL", targetAmount: 3000 })).toBe("Ziel 3.000 €");
    expect(accountSubtitle({ ...base, type: "GOAL" })).toBe("Noch kein Ziel");
    expect(accountSubtitle({ ...base, type: "GOAL", targetAmount: 0 })).toBe("Noch kein Ziel");
  });
});

describe("yearMonthInBerlin", () => {
  it("uses Berlin time, not UTC, at a month boundary", () => {
    // 23:30 UTC on 30 Nov is already 1 Dec in Berlin (UTC+1).
    expect(yearMonthInBerlin(new Date("2026-11-30T23:30:00Z"))).toEqual({ year: 2026, month: 12 });
  });
});

describe("accountDeltas", () => {
  const entry = (sign: 1 | -1, amount: number, year: number | null, iso: string): DeltaEntry => ({
    sign,
    amount,
    year,
    createdAt: new Date(iso),
  });

  it("nets in and out for this year and this month", () => {
    const result = accountDeltas(
      [
        entry(1, 200, 2026, "2026-12-03T10:00:00Z"),
        entry(-1, 80, 2026, "2026-12-10T10:00:00Z"),
        entry(1, 500, 2026, "2026-06-01T10:00:00Z"),
      ],
      now,
    );
    expect(result).toEqual({ monthDelta: 120, yearDelta: 620 });
  });

  it("ignores entries booked for another year, even when typed in this month", () => {
    const result = accountDeltas([entry(1, 4200, 2025, "2026-12-03T10:00:00Z")], now);
    expect(result).toEqual({ monthDelta: 0, yearDelta: 0 });
  });

  it("rounds away floating point noise", () => {
    const result = accountDeltas(
      [entry(1, 0.1, 2026, "2026-12-01T10:00:00Z"), entry(1, 0.2, 2026, "2026-12-01T10:00:00Z")],
      now,
    );
    expect(result.monthDelta).toBe(0.3);
  });
});

describe("isSavingsAccountType", () => {
  it("accepts only the three types", () => {
    expect(isSavingsAccountType("DEPOT")).toBe(true);
    expect(isSavingsAccountType("depot")).toBe(false);
    expect(isSavingsAccountType(null)).toBe(false);
  });
});

describe("accountDeltas with dated movements (S4)", () => {
  const typedLate = new Date("2026-12-10T10:00:00Z");
  it("counts a dated movement by its day, not by when it was typed in", () => {
    const entries: DeltaEntry[] = [
      { sign: 1, amount: 200, year: 2026, createdAt: typedLate, date: "2026-11-28" },
      { sign: -1, amount: 50, year: 2026, createdAt: typedLate, date: "2026-12-03" },
      { sign: 1, amount: 999, year: 2025, createdAt: typedLate, date: "2025-12-31" },
    ];
    expect(accountDeltas(entries, now)).toEqual({ monthDelta: -50, yearDelta: 150 });
  });
});
