import { describe, expect, it } from "vitest";

import {
  daysToNextMonth,
  dueDate,
  earlyEntry,
  isEarlyIncome,
  entryStatus,
  isEarlyFor,
  openAmount,
  pickEntry,
  type EntryCandidate,
} from "./entry-match";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function entry(over: Partial<EntryCandidate> & { id: string }): EntryCandidate {
  return { section: "EXPENSE", columnId: "c1", label: "X", amount: 50, dueDay: null, matchKey: null, ...over };
}

describe("dueDate", () => {
  it("clamps to the last day of the month", () => {
    expect(dueDate({ year: 2027, month: 2 }, 31)).toEqual(d("2027-02-28"));
    expect(dueDate({ year: 2026, month: 12 }, 1)).toEqual(d("2026-12-01"));
  });
});

describe("isEarlyFor", () => {
  it("counts bookings 1 to 5 days before next month's due date", () => {
    expect(isEarlyFor(d("2026-12-30"), 1)).toBe(true);
    expect(isEarlyFor(d("2026-12-27"), 1)).toBe(true);
    expect(isEarlyFor(d("2026-12-26"), 1)).toBe(false);
    expect(isEarlyFor(d("2026-12-01"), 1)).toBe(false);
    // Due on the 31st of January is a month away.
    expect(isEarlyFor(d("2026-12-30"), 31)).toBe(false);
  });
});

describe("earlyEntry", () => {
  const rent = entry({ id: "rent", label: "Miete", amount: 850, dueDay: 1 });
  const tx = { key: "hausverwaltung", counterparty: "Hausverwaltung", purpose: "Miete Januar", amount: -850 };

  it("finds next month's entry by label within the window", () => {
    expect(earlyEntry({ ...tx, bookingDate: d("2026-12-30") }, [rent])?.id).toBe("rent");
    expect(earlyEntry({ ...tx, bookingDate: d("2026-12-20") }, [rent])).toBeNull();
  });

  it("uses the learned key instead of the label", () => {
    const learned = { ...rent, matchKey: "hausverwaltung" };
    const other = { ...tx, key: "vermieter", counterparty: "Vermieter", purpose: "Miete" };
    expect(earlyEntry({ ...tx, bookingDate: d("2026-12-30") }, [learned])?.id).toBe("rent");
    expect(earlyEntry({ ...other, bookingDate: d("2026-12-30") }, [learned])).toBeNull();
  });

  it("ignores entries without a due day and money in the wrong direction", () => {
    expect(earlyEntry({ ...tx, bookingDate: d("2026-12-30") }, [{ ...rent, dueDay: null }])).toBeNull();
    expect(earlyEntry({ ...tx, amount: 850, bookingDate: d("2026-12-30") }, [rent])).toBeNull();
  });
});

describe("pickEntry", () => {
  const none = new Map<string, number>();

  it("prefers the learned key, then the label, then a unique amount", () => {
    const a = entry({ id: "a", label: "Strom", amount: 65, matchKey: "stadtwerke" });
    const b = entry({ id: "b", label: "Internet", amount: 39.99 });
    const c = entry({ id: "c", label: "Handy", amount: 20 });
    const tx = { counterparty: "Stadtwerke", purpose: null };
    expect(pickEntry({ ...tx, key: "stadtwerke", amount: -70 }, [a, b, c], none)).toEqual({ entry: a, by: "key" });
    expect(pickEntry({ key: "telekom", counterparty: "Telekom", purpose: "Internet Dez", amount: -39.99 }, [a, b, c], none))
      .toEqual({ entry: b, by: "label" });
    expect(pickEntry({ key: "o2", counterparty: "O2", purpose: null, amount: -20 }, [a, b, c], none))
      .toEqual({ entry: c, by: "amount" });
  });

  it("does not link small or ambiguous amounts", () => {
    const a = entry({ id: "a", amount: 9.99 });
    const b = entry({ id: "b", amount: 30 });
    const c = entry({ id: "c", amount: 30 });
    expect(pickEntry({ key: "x", counterparty: "X1", purpose: null, amount: -9.99 }, [a], none)).toBeNull();
    expect(pickEntry({ key: "x", counterparty: "X1", purpose: null, amount: -30 }, [b, c], none)).toBeNull();
  });

  it("fills the first open entry when several fit", () => {
    const a = entry({ id: "a", label: "Miete", amount: 850 });
    const b = entry({ id: "b", label: "Miete", amount: 850 });
    const tx = { key: "hv", counterparty: "HV", purpose: "Miete", amount: -850 };
    expect(pickEntry(tx, [a, b], new Map([["a", 850]]))?.entry.id).toBe("b");
  });

  it("matches income only with income entries", () => {
    const salary = entry({ id: "s", section: "INCOME", columnId: null, label: "Gehalt", amount: 2800 });
    const tx = { key: "firma", counterparty: "Firma", purpose: "Gehalt", amount: 2812 };
    expect(pickEntry(tx, [salary], none)?.entry.id).toBe("s");
    expect(pickEntry({ ...tx, amount: -2812 }, [salary], none)).toBeNull();
  });
});

describe("entryStatus", () => {
  const dec = { year: 2026, month: 12 };
  it("is paid once the amount is reached", () => {
    expect(entryStatus({ amount: 850, dueDay: 1 }, 850, dec, d("2026-12-17"))).toBe("paid");
    expect(entryStatus({ amount: 850, dueDay: 1 }, 849.996, dec, d("2026-12-17"))).toBe("paid");
  });
  it("is overdue after the due date, open or partial before", () => {
    expect(entryStatus({ amount: 29.9, dueDay: 10 }, 0, dec, d("2026-12-17"))).toBe("overdue");
    expect(entryStatus({ amount: 29.9, dueDay: 17 }, 0, dec, d("2026-12-17"))).toBe("open");
    expect(entryStatus({ amount: 100, dueDay: 20 }, 40, dec, d("2026-12-17"))).toBe("partial");
    expect(entryStatus({ amount: 100, dueDay: null }, 0, dec, d("2027-01-17"))).toBe("open");
  });
  it("openAmount never goes below zero", () => {
    expect(openAmount({ amount: 100 }, 40)).toBe(60);
    expect(openAmount({ amount: 100 }, 120)).toBe(0);
  });
});

describe("pickEntry income tolerance", () => {
  it("links a salary within ±10 % of the plan", () => {
    const salary = entry({ id: "s", section: "INCOME", columnId: null, label: "Gehalt", amount: 2800 });
    const tx = { key: "firma", counterparty: "Firma", purpose: "Lohn", amount: 2812 };
    expect(pickEntry(tx, [salary], new Map())).toEqual({ entry: salary, by: "amount" });
    expect(pickEntry({ ...tx, amount: 3200 }, [salary], new Map())).toBeNull();
  });
});

describe("isEarlyIncome", () => {
  const salary = { key: "factory innovations", counterparty: "Factory Innovations GmbH", purpose: "Lohn", amount: 2365.77 };
  const gehalt = (id: string, amount = 2365.77) => entry({ id, section: "INCOME", columnId: null, label: "Gehalt", amount });

  it("counts the last 5 days of a month", () => {
    expect(daysToNextMonth(d("2026-11-30"))).toBe(1);
    expect(daysToNextMonth(d("2026-12-27"))).toBe(5);
    expect(daysToNextMonth(d("2026-12-26"))).toBe(6);
  });

  it("moves month-end salary to the next month that plans it", () => {
    const tx = { ...salary, bookingDate: d("2026-11-30") };
    // November's salary came on 30.10. and already covers November's entry.
    const octSalary = { ...salary, amount: 2145.64 };
    expect(isEarlyIncome(tx, [gehalt("dec")], [gehalt("nov")], [octSalary])).toBe(true);
    // No plan for the booking month at all (first month of the app).
    expect(isEarlyIncome(tx, [gehalt("dec")], [], [])).toBe(true);
  });

  it("keeps it when the booking month still waits for it", () => {
    const tx = { ...salary, bookingDate: d("2026-11-28") };
    expect(isEarlyIncome(tx, [gehalt("dec")], [gehalt("nov")], [])).toBe(false);
  });

  it("needs the end of the month, money in and a plan in the next month", () => {
    expect(isEarlyIncome({ ...salary, bookingDate: d("2026-11-20") }, [gehalt("dec")], [], [])).toBe(false);
    expect(isEarlyIncome({ ...salary, amount: -50, bookingDate: d("2026-11-30") }, [gehalt("dec")], [], [])).toBe(false);
    expect(isEarlyIncome({ ...salary, bookingDate: d("2026-11-30") }, [], [], [])).toBe(false);
    // Small amounts move only by label or key, never by amount.
    const small = { key: "x", counterparty: "X", purpose: null, amount: 50 };
    expect(isEarlyIncome({ ...small, bookingDate: d("2026-11-30") }, [gehalt("dec", 50)], [], [])).toBe(false);
  });
});
