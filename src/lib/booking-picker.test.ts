import { describe, expect, it } from "vitest";

import {
  groupPickerRows,
  isAtTarget,
  matchesPickerQuery,
  monthsLosing,
  neighbourMonth,
  placeLabel,
  type PickerRow,
} from "@/lib/booking-picker";
import { STANDARD_SECTION_LABELS } from "./section-labels";

const row = (p: Partial<PickerRow>): PickerRow => ({
  id: "x",
  merchant: "Rewe",
  date: "2026-11-10",
  amount: -43.18,
  group: "inbox",
  place: null,
  monthOffset: 0,
  ...p,
});

describe("placeLabel", () => {
  it("names sections and categories", () => {
    expect(placeLabel("INCOME", null, STANDARD_SECTION_LABELS)).toBe("Einnahme");
    expect(placeLabel("RUECKLAGE", null, STANDARD_SECTION_LABELS)).toBe("Rücklage");
    expect(placeLabel("EXPENSE", "Fixkosten", STANDARD_SECTION_LABELS)).toBe("Fixkosten");
    expect(placeLabel(null, null, STANDARD_SECTION_LABELS)).toBeNull();
  });
});

describe("isAtTarget", () => {
  const col = { kind: "column", columnId: "c1" } as const;
  it("matches the same column or section only", () => {
    expect(isAtTarget({ section: "EXPENSE", columnId: "c1", ignored: false }, col)).toBe(true);
    expect(isAtTarget({ section: "EXPENSE", columnId: "c2", ignored: false }, col)).toBe(false);
    expect(isAtTarget({ section: "INCOME", columnId: null, ignored: false }, { kind: "section", section: "INCOME" })).toBe(true);
  });
  it("never treats an ignored row as placed", () => {
    expect(isAtTarget({ section: "EXPENSE", columnId: "c1", ignored: true }, col)).toBe(false);
  });
});

describe("matchesPickerQuery", () => {
  it("finds words in merchant or place", () => {
    expect(matchesPickerQuery(row({ place: "Lebensmittel" }), "rewe leben")).toBe(true);
    expect(matchesPickerQuery(row({}), "edeka")).toBe(false);
    expect(matchesPickerQuery(row({}), "  ")).toBe(true);
  });
  it("finds an amount as typed, either direction", () => {
    expect(matchesPickerQuery(row({}), "43,18")).toBe(true);
    expect(matchesPickerQuery(row({}), "43.18 €")).toBe(true);
    expect(matchesPickerQuery(row({ amount: 2365.77 }), "2365,77")).toBe(true);
    expect(matchesPickerQuery(row({}), "43,19")).toBe(false);
  });
});

describe("groupPickerRows", () => {
  it("puts the inbox first, newest first, and drops empty groups", () => {
    const groups = groupPickerRows([
      row({ id: "a", group: "assigned", date: "2026-11-02" }),
      row({ id: "b", group: "inbox", date: "2026-11-03" }),
      row({ id: "c", group: "inbox", date: "2026-11-20" }),
    ]);
    expect(groups.map((g) => g.group)).toEqual(["inbox", "assigned"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(["c", "b"]);
  });
});

describe("neighbour months", () => {
  it("crosses the year in both directions", () => {
    expect(neighbourMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(neighbourMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
    expect(neighbourMonth(2026, 12, 0)).toEqual({ year: 2026, month: 12 });
  });

  it("names only months that lose a placed booking", () => {
    const rows = [
      row({ id: "salary", group: "assigned", monthOffset: -1 }),
      row({ id: "open", group: "inbox", monthOffset: 1 }),
      row({ id: "here", group: "assigned", monthOffset: 0 }),
    ];
    expect(monthsLosing(rows, ["salary", "open", "here"])).toEqual([-1]);
    expect(monthsLosing(rows, ["open"])).toEqual([]);
  });
});
