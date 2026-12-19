import { describe, expect, it } from "vitest";

import {
  dueDate,
  effectivePaid,
  entryStatus,
  mayLearnKey,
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

  it("gives a second booking of a paid merchant to the open entry that fits it", () => {
    const income = (over: Partial<EntryCandidate> & { id: string }) => entry({ section: "INCOME", columnId: null, ...over });
    const salary = income({ id: "s", label: "Gehalt", amount: 2145.64, matchKey: "factory innovations" });
    const expenses = income({ id: "e", label: "Edenred Ersatz", amount: 50 });
    const refund = { key: "factory innovations", counterparty: "Factory Innovations GmbH", purpose: "Private Auslage / Rewe", amount: 50 };
    // Salary not there yet: the employer's money pays the salary entry.
    expect(pickEntry(refund, [salary, expenses], none)?.entry.id).toBe("s");
    // Salary paid: the 50 € go to the open entry with that amount.
    expect(pickEntry(refund, [salary, expenses], new Map([["s", 2145.64]]))).toEqual({ entry: expenses, by: "amount" });

    const buffer = income({ id: "p", label: "Puffer", amount: 100, matchKey: "eduard lisovskij" });
    const xmas = income({ id: "x", label: "Für Weihnachten", amount: 700 });
    const back = { key: "eduard lisovskij", counterparty: "Eduard Lisovskij", purpose: null, amount: 700 };
    expect(pickEntry(back, [buffer, xmas], new Map([["p", 100]]))?.entry.id).toBe("x");
    // Nothing else fits: the merchant's entry takes it after all.
    expect(pickEntry({ ...back, amount: 40 }, [buffer, xmas], new Map([["p", 100]]))?.entry.id).toBe("p");
  });

  it("lets an open entry with the exact amount win over the merchant's entry", () => {
    const rewe = entry({ id: "r", label: "Rewe", amount: 42.07, matchKey: "rewe prerower" });
    const week = entry({ id: "w", label: "Woche 1", amount: 104.26 });
    const tx = { key: "rewe prerower", counterparty: "REWE SAGT DANKE", purpose: "Girokartenumsatz" };
    expect(pickEntry({ ...tx, amount: -104.26 }, [rewe, week], none)).toEqual({ entry: week, by: "amount" });
    // Any other amount stays with the merchant's entry.
    expect(pickEntry({ ...tx, amount: -17.9 }, [rewe, week], none)).toEqual({ entry: rewe, by: "key" });
    // The merchant's entry fits to the cent itself: it keeps the booking.
    const same = entry({ id: "s", label: "Wocheneinkauf", amount: 42.07 });
    expect(pickEntry({ ...tx, amount: -42.07 }, [rewe, same], none)?.entry.id).toBe("r");
  });

  it("links an entry by its name even when it learned another merchant", () => {
    const dm = entry({ id: "d", label: "dm", amount: 25.45, matchKey: "amazon payments" });
    const tx = { key: "dm drogerie", counterparty: "DM Drogerie/Prerower Platz 1", purpose: "Girokartenumsatz", amount: -25.45 };
    expect(pickEntry(tx, [dm], none)).toEqual({ entry: dm, by: "label" });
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

describe("mayLearnKey", () => {
  it("learns from a name match, and from an amount only for bills and income", () => {
    const oneOff = entry({ id: "d", label: "dm", amount: 25.45 });
    const bill = entry({ id: "m", label: "Miete", amount: 850, dueDay: 1 });
    const salary = entry({ id: "s", section: "INCOME", columnId: null, label: "Gehalt", amount: 2800 });
    expect(mayLearnKey(oneOff, "label", false)).toBe(true);
    expect(mayLearnKey(oneOff, "amount", true)).toBe(false);
    expect(mayLearnKey(bill, "amount", true)).toBe(true);
    expect(mayLearnKey(salary, "amount", true)).toBe(true);
    // An automatic amount guess never teaches anything.
    expect(mayLearnKey(bill, "amount", false)).toBe(false);
    expect(mayLearnKey(bill, "key", true)).toBe(false);
  });
});

describe("effectivePaid", () => {
  it("counts a tick by hand as the full amount", () => {
    expect(effectivePaid(50, 0, false)).toBe(0);
    expect(effectivePaid(50, 20, true)).toBe(50);
    expect(effectivePaid(50, 60, true)).toBe(60); // more linked than planned stays
  });
});
