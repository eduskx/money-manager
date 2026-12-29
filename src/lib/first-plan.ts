// The guided setup of an empty household (Edu's pick A, 2026-12-29): bank,
// income, own categories. Client-safe and pure; the DB part is first-plan-db.ts.

import type { NewCategory } from "@/lib/category-create";

export const FIRST_PLAN_INCOME_LABEL = "Gehalt";

/** A category as the setup collects it. Fixkosten is always there and never part of the list. */
export type SetupCategory = Pick<NewCategory, "name" | "emoji"> & {
  /** 0 = no amount yet. */
  estimate: NonNullable<NewCategory["estimate"]>;
};

/** The one category the setup suggests beside Fixkosten (Edu, 2026-12-30). Only added on a tap. */
const SUGGESTED_CATEGORY: SetupCategory = {
  name: "Einkäufe",
  emoji: "🛒",
  estimate: { amount: 200, per: "month" },
};

/** The suggestion, or null once a category of that name is in the list. */
export function suggestCategory(categories: readonly SetupCategory[]): SetupCategory | null {
  const name = SUGGESTED_CATEGORY.name.toLowerCase();
  return categories.some((c) => c.name.toLowerCase() === name) ? null : SUGGESTED_CATEGORY;
}

/** Money in, as the salary suggestion needs it. */
export type IncomeBooking = {
  /** `YYYY-MM-DD`. */
  date: string;
  amount: number;
  counterparty: string | null;
  purpose: string | null;
  bookingText: string | null;
};

/** Smaller amounts are refunds or pocket money, not a salary (same limit as the income match). */
const MIN_SALARY = 300;
/** A repeated payment may vary this much and still be the same income. */
const SAME_INCOME = 0.25;
const SALARY_WORDS = /gehalt|\blohn|besoldung|bezüge|bezuege|arbeitsentgelt|salary/i;

/**
 * The monthly salary the bookings show: the newest one the bank or the
 * employer calls a salary, else the largest payment that the same sender made
 * in two different months. null when nothing is clear enough to prefill.
 */
export function suggestSalary(bookings: readonly IncomeBooking[]): number | null {
  const newestFirst = bookings.filter((b) => b.amount >= MIN_SALARY).sort((a, b) => b.date.localeCompare(a.date));
  const named = newestFirst.find((b) => SALARY_WORDS.test(`${b.bookingText ?? ""} ${b.purpose ?? ""}`));
  if (named) return named.amount;

  const sender = (b: IncomeBooking) => b.counterparty?.trim().toLowerCase() || null;
  const repeated = newestFirst.filter((b, i) =>
    newestFirst.some(
      (earlier, j) =>
        j > i &&
        sender(b) !== null &&
        sender(earlier) === sender(b) &&
        earlier.date.slice(0, 7) !== b.date.slice(0, 7) &&
        Math.abs(earlier.amount - b.amount) <= b.amount * SAME_INCOME,
    ),
  );
  return repeated.length > 0 ? Math.max(...repeated.map((b) => b.amount)) : null;
}
