import { describe, expect, it } from "vitest";
import {
  countsIn,
  countsInBasis,
  dueMonths,
  isDueIn,
  isMonthly,
  nextDue,
  nextDueText,
  normalizeRecurrence,
  repeatBadge,
} from "./recurrence";

describe("recurrence", () => {
  it("treats a missing interval or month as monthly", () => {
    expect(isMonthly({ repeatMonths: null, dueMonth: null })).toBe(true);
    expect(isMonthly({ repeatMonths: 12, dueMonth: null })).toBe(true);
    expect(isMonthly({ repeatMonths: 1, dueMonth: 3 })).toBe(true);
    expect(isDueIn({ repeatMonths: null, dueMonth: null }, 7)).toBe(true);
  });

  it("finds the due months of quarterly, half-yearly and yearly items", () => {
    expect(dueMonths({ repeatMonths: 3, dueMonth: 2 })).toEqual([2, 5, 8, 11]);
    expect(dueMonths({ repeatMonths: 3, dueMonth: 12 })).toEqual([3, 6, 9, 12]);
    expect(dueMonths({ repeatMonths: 6, dueMonth: 9 })).toEqual([3, 9]);
    expect(dueMonths({ repeatMonths: 12, dueMonth: 3 })).toEqual([3]);
  });

  it("finds the next due month across the year end", () => {
    const yearly = { repeatMonths: 12, dueMonth: 3 };
    expect(nextDue(yearly, 2026, 12)).toEqual({ year: 2027, month: 3 });
    expect(nextDue(yearly, 2027, 3)).toEqual({ year: 2027, month: 3 });
    expect(nextDue({ repeatMonths: 6, dueMonth: 5 }, 2026, 12)).toEqual({ year: 2027, month: 5 });
    expect(nextDue({ repeatMonths: null, dueMonth: null }, 2026, 12)).toEqual({ year: 2026, month: 12 });
  });

  it("normalizes form input", () => {
    expect(normalizeRecurrence("12", "3")).toEqual({ repeatMonths: 12, dueMonth: 3 });
    expect(normalizeRecurrence("1", "3")).toEqual({ repeatMonths: null, dueMonth: null });
    expect(normalizeRecurrence("5", "3")).toEqual({ repeatMonths: null, dueMonth: null });
    expect(normalizeRecurrence("6", "13")).toEqual({ repeatMonths: null, dueMonth: null });
    expect(normalizeRecurrence(3, 0)).toEqual({ repeatMonths: null, dueMonth: null });
  });
});

describe("countsIn and texts", () => {
  const yearly = { repeatMonths: 12, dueMonth: 3 };
  it("counts a yearly item only in its month, the Standardplan only monthly items", () => {
    expect(countsIn(yearly, { year: 2027, month: 3 })).toBe(true);
    expect(countsIn(yearly, { year: 2027, month: 4 })).toBe(false);
    expect(countsInBasis(yearly, { year: 2026, month: 12 })).toBe(false);
    expect(countsInBasis({ repeatMonths: null, dueMonth: null }, { year: 2026, month: 12 })).toBe(true);
  });
  it("words the badge and the next due month", () => {
    expect(repeatBadge(yearly)).toBe("jährlich");
    expect(repeatBadge({ repeatMonths: 3, dueMonth: 1 })).toBe("alle 3 Monate");
    expect(repeatBadge({ repeatMonths: null, dueMonth: null })).toBeNull();
    expect(nextDueText(yearly, 2026, 12)).toBe("nächste: März");
    expect(nextDueText(yearly, 2027, 3)).toBeNull();
    expect(nextDueText({ repeatMonths: 6, dueMonth: 2 }, null, null)).toBe("fällig im Feb, Aug");
  });
});
