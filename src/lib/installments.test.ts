import { describe, expect, it } from "vitest";
import {
  installmentOverview,
  installmentCountsIn,
  installmentLabel,
  installmentNumber,
  installmentOffText,
  installmentSpan,
  isPaidOff,
  lastInstallment,
  normalizeInstallment,
  NO_INSTALLMENT,
  remainingAmount,
} from "./installments";
import { countsIn } from "./recurrence";

// Six installments from December 2026: Dec 2026 … May 2027.
const jobcenter = { installmentCount: 6, installmentFromYear: 2026, installmentFromMonth: 12 };

describe("installments", () => {
  it("counts the installment by month across the year end", () => {
    expect(installmentNumber(jobcenter, { year: 2026, month: 11 })).toBeNull();
    expect(installmentNumber(jobcenter, { year: 2026, month: 12 })).toBe(1);
    expect(installmentNumber(jobcenter, { year: 2027, month: 2 })).toBe(3);
    expect(installmentNumber(jobcenter, { year: 2027, month: 5 })).toBe(6);
    expect(installmentNumber(jobcenter, { year: 2027, month: 6 })).toBeNull();
    expect(lastInstallment(jobcenter)).toEqual({ year: 2027, month: 5 });
  });

  it("counts only inside its range, other entries always", () => {
    expect(installmentCountsIn(jobcenter, { year: 2027, month: 1 })).toBe(true);
    expect(installmentCountsIn(jobcenter, { year: 2027, month: 6 })).toBe(false);
    expect(installmentCountsIn(NO_INSTALLMENT, { year: 2027, month: 6 })).toBe(true);
  });

  it("is paid off only after the last month", () => {
    expect(isPaidOff(jobcenter, { year: 2027, month: 5 })).toBe(false);
    expect(isPaidOff(jobcenter, { year: 2027, month: 6 })).toBe(true);
    expect(isPaidOff(jobcenter, { year: 2026, month: 1 })).toBe(false);
    expect(isPaidOff(NO_INSTALLMENT, { year: 2099, month: 1 })).toBe(false);
  });

  it("knows what is left to pay, this month included", () => {
    expect(remainingAmount(jobcenter, 50, { year: 2026, month: 11 })).toBe(300);
    expect(remainingAmount(jobcenter, 50, { year: 2026, month: 12 })).toBe(300);
    expect(remainingAmount(jobcenter, 50, { year: 2027, month: 5 })).toBe(50);
    expect(remainingAmount(jobcenter, 50, { year: 2027, month: 6 })).toBe(0);
  });

  it("words the label, span and off months", () => {
    expect(installmentLabel(jobcenter, { year: 2027, month: 1 })).toBe("Rate 2 von 6");
    expect(installmentLabel(jobcenter, { year: 2027, month: 7 })).toBeNull();
    expect(installmentSpan(jobcenter)).toBe("Dez 2026 bis Mai 2027");
    expect(installmentOffText(jobcenter, { year: 2027, month: 6 })).toBe("abbezahlt im Mai 2027");
    expect(installmentOffText(jobcenter, { year: 2026, month: 10 })).toBe("erste Rate im Dezember");
    expect(installmentOffText(jobcenter, { year: 2025, month: 10 })).toBe("erste Rate im Dezember 2026");
    expect(installmentOffText(jobcenter, { year: 2027, month: 1 })).toBeNull();
  });

  it("cleans form input", () => {
    expect(normalizeInstallment("6", "2026", "12")).toEqual(jobcenter);
    expect(normalizeInstallment("1", "2026", "12")).toEqual(NO_INSTALLMENT);
    expect(normalizeInstallment("121", "2026", "12")).toEqual(NO_INSTALLMENT);
    expect(normalizeInstallment("6", "2026", "13")).toEqual(NO_INSTALLMENT);
    expect(normalizeInstallment("", "", "")).toEqual(NO_INSTALLMENT);
  });

  it("plugs into countsIn: inside the range only, never in the Monatsgrundlage", () => {
    const entry = { repeatMonths: null, dueMonth: null, ...jobcenter };
    expect(countsIn(entry, { year: 2027, month: 3 })).toBe(true);
    expect(countsIn(entry, { year: 2027, month: 8 })).toBe(false);
    expect(countsIn(entry, null)).toBe(false);
  });
});

describe("installmentOverview", () => {
  it("lists the installments running this month, longest to go first", () => {
    const columns = [
      {
        name: "Fixkosten",
        entries: [
          { id: "a", label: "Miete", amount: 800 },
          { id: "b", label: "Handy", amount: 20, installmentCount: 12, installmentFromYear: 2026, installmentFromMonth: 3 },
        ],
      },
      { name: "Raten", entries: [{ id: "c", label: "Jobcenter", amount: 50, ...jobcenter }] },
    ];
    const o = installmentOverview(columns, { year: 2026, month: 12 });
    expect(o.items.map((i) => [i.label, i.number, i.count, i.remaining, i.columnName, i.lastLabel])).toEqual([
      ["Jobcenter", 1, 6, 300, "Raten", "Mai 2027"],
      ["Handy", 10, 12, 60, "Fixkosten", "Februar 2027"],
    ]);
    expect(o.monthTotal).toBe(70);
    expect(o.remainingTotal).toBe(360);
    expect(installmentOverview(columns, { year: 2027, month: 6 }).items).toEqual([]);
  });
});
