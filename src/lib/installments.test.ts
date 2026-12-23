import { describe, expect, it } from "vitest";
import {
  installmentBasisLabel,
  installmentCountsIn,
  installmentItem,
  installmentLabel,
  installmentLoad,
  installmentNumber,
  installmentOffText,
  installmentOverview,
  installmentSpan,
  isPaidOff,
  lastInstallment,
  normalizeInstallment,
  NO_INSTALLMENT,
  overviewOfEntries,
  payOffCount,
  remainingAmount,
  sortInstallments,
} from "./installments";
import { countsIn, countsInBasis } from "./recurrence";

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

  it("plugs into countsIn: inside the range only", () => {
    const entry = { repeatMonths: null, dueMonth: null, ...jobcenter };
    expect(countsIn(entry, { year: 2027, month: 3 })).toBe(true);
    expect(countsIn(entry, { year: 2027, month: 8 })).toBe(false);
  });
});

describe("in the Monatsgrundlage", () => {
  const entry = { repeatMonths: null, dueMonth: null, ...jobcenter };

  it("counts from the month before the first installment to the last one", () => {
    expect(countsInBasis(entry, { year: 2026, month: 10 })).toBe(false);
    expect(countsInBasis(entry, { year: 2026, month: 11 })).toBe(true);
    expect(countsInBasis(entry, { year: 2027, month: 5 })).toBe(true);
    expect(countsInBasis(entry, { year: 2027, month: 6 })).toBe(false);
  });

  it("says until when it is there", () => {
    expect(installmentBasisLabel(entry, { year: 2026, month: 12 })).toBe("Rate · noch bis Mai 2027");
    expect(installmentBasisLabel(entry, { year: 2026, month: 11 })).toBe("Rate · ab Dez 2026");
    expect(installmentBasisLabel({}, { year: 2026, month: 11 })).toBeNull();
  });
});

describe("the household's Raten", () => {
  const dec = { year: 2026, month: 12 };
  const plan = (id: string, amount: number, count: number, year: number, month: number) => ({
    id,
    label: id,
    amount,
    count,
    first: { year, month },
  });
  const phone = plan("Handy", 20, 12, 2026, 3);
  const sofa = plan("Sofa", 50, 6, 2026, 12);
  const bike = plan("Fahrrad", 45, 10, 2027, 1);
  const washer = plan("Waschmaschine", 30, 10, 2026, 1);

  it("know what is behind and what is left", () => {
    expect(installmentItem(phone, dec, false)).toMatchObject({
      state: "running",
      number: 10,
      done: 9,
      remaining: 60,
      last: { year: 2027, month: 2 },
    });
    expect(installmentItem(phone, dec, true)).toMatchObject({ done: 10, remaining: 40, paid: true });
    expect(installmentItem(bike, dec, false)).toMatchObject({ state: "upcoming", number: null, done: 0, remaining: 450 });
    expect(installmentItem(washer, dec, false)).toMatchObject({ state: "done", number: null, done: 10, remaining: 0 });
  });

  it("add up, coming ones only in what is left", () => {
    const items = [phone, sofa, bike, washer].map((p) => installmentItem(p, dec, false));
    expect(installmentOverview(items)).toEqual({ running: 2, upcoming: 1, monthTotal: 70, remainingTotal: 810 });
    expect(sortInstallments(items).map((i) => i.id)).toEqual(["Fahrrad", "Sofa", "Handy", "Waschmaschine"]);
  });

  it("show the load per month until nothing is left", () => {
    expect(installmentLoad([phone, sofa], dec).map((m) => [m.month, m.total])).toEqual([
      [12, 70], [1, 70], [2, 70], [3, 50], [4, 50], [5, 50], [6, 0],
    ]);
    expect(installmentLoad([phone, sofa, bike], dec).at(-1)).toEqual({ year: 2027, month: 6, total: 45 });
    expect(installmentLoad([washer], dec)).toEqual([{ ...dec, total: 0 }]);
  });

  it("can end this month", () => {
    expect(payOffCount(phone, dec)).toBe(10);
    expect(payOffCount(bike, dec)).toBeNull();
    expect(payOffCount(phone, { year: 2027, month: 2 })).toBeNull();
  });

  it("count from the entries of a month as well", () => {
    const columns = [
      {
        entries: [
          { id: "a", label: "Miete", amount: 800, paid: 0 },
          { id: "b", label: "Jobcenter", amount: 50, paid: 50, ...jobcenter },
        ],
        notDue: [
          { id: "c", label: "Rad", amount: 10, paid: 0, installmentCount: 2, installmentFromYear: 2027, installmentFromMonth: 1 },
        ],
      },
    ];
    expect(overviewOfEntries(columns, dec)).toEqual({ running: 1, upcoming: 1, monthTotal: 50, remainingTotal: 270 });
  });
});
