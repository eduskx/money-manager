import { describe, expect, it } from "vitest";

import { manualBookingDate, parseQuickEntry } from "./quick-add";

const base = { kind: "EXPENSE", year: "2026", month: "12", label: "Bäcker", amount: "4,50", columnId: "col1" };

describe("parseQuickEntry", () => {
  it("accepts an expense with a column", () => {
    expect(parseQuickEntry(base)).toEqual({
      ok: true,
      entry: { kind: "EXPENSE", year: 2026, month: 12, label: "Bäcker", amount: 4.5, formula: null, columnId: "col1" },
    });
  });

  it("keeps a formula next to its result", () => {
    const r = parseQuickEntry({ ...base, amount: "=3+1,5" });
    expect(r.ok && r.entry.amount).toBe(4.5);
    expect(r.ok && r.entry.formula).toBe("=3+1,5");
  });

  it("drops the column for an income", () => {
    const r = parseQuickEntry({ ...base, kind: "INCOME" });
    expect(r.ok && r.entry.columnId).toBeNull();
  });

  it("needs a column for an expense", () => {
    expect(parseQuickEntry({ ...base, columnId: undefined })).toEqual({ ok: false, message: "Bitte wähle eine Kategorie." });
  });

  it("needs a label", () => {
    const r = parseQuickEntry({ ...base, label: "   " });
    expect(r).toEqual({ ok: false, message: "Wofür war es? Ein Stichwort reicht." });
  });

  it("rejects empty, zero, negative and oversized amounts", () => {
    for (const amount of ["", "0", "-5", "abc"]) {
      expect(parseQuickEntry({ ...base, amount })).toEqual({ ok: false, message: "Bitte gib einen Betrag über 0 ein." });
    }
    expect(parseQuickEntry({ ...base, amount: "10000000000" })).toEqual({ ok: false, message: "Dieser Betrag ist zu groß." });
  });

  it("rejects unknown kinds and broken months", () => {
    expect(parseQuickEntry({ ...base, kind: "RUECKLAGE" }).ok).toBe(false);
    expect(parseQuickEntry({ ...base, month: "13" }).ok).toBe(false);
  });
});

describe("manualBookingDate", () => {
  const now = new Date(2026, 11, 16, 20, 30);

  it("is today in the current month", () => {
    expect(manualBookingDate(2026, 12, now).toISOString()).toBe("2026-12-16T00:00:00.000Z");
  });

  it("is the last day of a past month and the first of a future one", () => {
    expect(manualBookingDate(2026, 11, now).toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(manualBookingDate(2026, 2, now).toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(manualBookingDate(2027, 1, now).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});
