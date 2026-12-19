import { describe, expect, it } from "vitest";

import { commonKey, fitScore, groupForPicker, mayLearnByHand, pickerRange, type PickerTx } from "@/lib/entry-link-picker";
import type { EntryCandidate } from "@/lib/entry-match";

const salary: EntryCandidate = {
  id: "e1",
  section: "INCOME",
  columnId: null,
  label: "Gehalt",
  amount: 2365.77,
  dueDay: 30,
  matchKey: null,
};

let n = 0;
function tx(amount: number, counterparty: string, date: string, entryId: string | null = null): PickerTx {
  return {
    id: `t${n++}`,
    key: counterparty.toLowerCase(),
    counterparty,
    purpose: null,
    amount,
    bookingDate: new Date(`${date}T00:00:00Z`),
    entryId,
  };
}

describe("groupForPicker", () => {
  it("keeps only money in for income, linked first, then fits, then the rest by date", () => {
    const linked = tx(2365.77, "Muster Moebel", "2026-10-30", "e1");
    const fit = tx(2371.04, "Muster Moebel", "2026-11-28");
    const refund = tx(63.2, "Amazon", "2026-12-12");
    const older = tx(20, "Max", "2026-10-24");
    const out = tx(-850, "Hausverwaltung", "2026-12-01");
    const g = groupForPicker(salary, [refund, out, older, fit, linked]);
    expect(g.linked).toEqual([linked]);
    expect(g.suggested).toEqual([fit]);
    expect(g.others).toEqual([refund, older]);
  });

  it("puts a booking that names the entry before an amount match", () => {
    const rent: EntryCandidate = { ...salary, id: "e2", section: "EXPENSE", columnId: "c", label: "Miete", amount: 850 };
    const byAmount = tx(-850, "Somebody", "2026-12-02");
    const byName = { ...tx(-800, "Hausverwaltung", "2026-12-01"), purpose: "Miete Dezember" };
    expect(groupForPicker(rent, [byAmount, byName]).suggested).toEqual([byName, byAmount]);
  });
});

describe("fitScore", () => {
  it("allows ±10 % for income and the exact cent for spending", () => {
    expect(fitScore(salary, tx(2500, "X", "2026-12-01"))).toBe(1);
    expect(fitScore(salary, tx(2700, "X", "2026-12-01"))).toBe(0);
    const bill: EntryCandidate = { ...salary, section: "EXPENSE", label: "Strom", amount: 72 };
    expect(fitScore(bill, tx(-72, "X", "2026-12-01"))).toBe(1);
    expect(fitScore(bill, tx(-72.01, "X", "2026-12-01"))).toBe(0);
  });
});

describe("mayLearnByHand", () => {
  it("learns for income, bills and Fixkosten, never for a weekly shopping entry", () => {
    expect(mayLearnByHand({ section: "INCOME", dueDay: null, matchKey: null }, false)).toBe(true);
    expect(mayLearnByHand({ section: "EXPENSE", dueDay: 3, matchKey: null }, false)).toBe(true);
    expect(mayLearnByHand({ section: "EXPENSE", dueDay: null, matchKey: null }, true)).toBe(true);
    expect(mayLearnByHand({ section: "EXPENSE", dueDay: null, matchKey: null }, false)).toBe(false);
    expect(mayLearnByHand({ section: "INCOME", dueDay: null, matchKey: "x" }, false)).toBe(false);
  });
});

describe("helpers", () => {
  it("commonKey needs one shared key", () => {
    expect(commonKey(["a", "a"])).toBe("a");
    expect(commonKey(["a", "b"])).toBeNull();
    expect(commonKey([null])).toBeNull();
  });

  it("pickerRange reaches back about three months and a week past the month", () => {
    const { from, to } = pickerRange({ year: 2026, month: 12 });
    expect(from.toISOString().slice(0, 10)).toBe("2026-08-31");
    expect(to.toISOString().slice(0, 10)).toBe("2027-01-07");
  });
});
