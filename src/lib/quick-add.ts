// Input rules of the add sheet (the "+" button). Client-safe: no Prisma.
// The sheet records a manual transaction (Ist) in a month: an expense in one
// of its columns, or an income. The plan (entries) is not touched.

import { z } from "zod";

import { readAmountInput } from "@/lib/calc";
import { FAILED } from "@/lib/messages";

export type QuickEntryKind = "EXPENSE" | "INCOME";

export type QuickEntry = {
  kind: QuickEntryKind;
  year: number;
  month: number;
  label: string;
  amount: number;
  formula: string | null;
  /** Set for expenses only. */
  columnId: string | null;
};

export type QuickAddState =
  | { status: "idle" }
  | { status: "saved"; at: number }
  | { status: "error"; message: string };

const Raw = z.object({
  kind: z.enum(["EXPENSE", "INCOME"]),
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  label: z.string().trim().min(1, "Wofür war es? Ein Stichwort reicht.").max(120),
  amount: z.string(),
  columnId: z.string().optional(),
});

/** Validates the sheet's form fields. Errors are short German UI messages. */
export function parseQuickEntry(
  input: Record<string, string | undefined>,
): { ok: true; entry: QuickEntry } | { ok: false; message: string } {
  const parsed = Raw.safeParse(input);
  if (!parsed.success) {
    const labelIssue = parsed.error.issues.find((i) => i.path[0] === "label");
    return { ok: false, message: labelIssue?.message ?? FAILED };
  }
  const { kind, year, month, label, columnId } = parsed.data;

  const { amount, formula } = readAmountInput(parsed.data.amount);
  if (amount === null || amount <= 0) {
    return { ok: false, message: "Bitte gib einen Betrag über 0 ein." };
  }
  // Decimal(12,2) in the database: ten digits before the comma at most.
  if (amount >= 1e10) {
    return { ok: false, message: "Dieser Betrag ist zu groß." };
  }
  if (kind === "EXPENSE" && !columnId) {
    return { ok: false, message: "Bitte wähle eine Kategorie." };
  }

  return {
    ok: true,
    entry: {
      kind,
      year,
      month,
      label,
      amount,
      formula,
      columnId: kind === "EXPENSE" ? (columnId ?? null) : null,
    },
  };
}

/**
 * Booking date of a manual transaction for the month the sheet shows: today
 * when that month is the current one, otherwise the last day of a past
 * month or the first day of a future month (closest to today). UTC
 * midnight, as stored in the `@db.Date` column.
 */
export function manualBookingDate(year: number, month: number, now: Date): Date {
  const current = now.getFullYear() * 12 + now.getMonth();
  const selected = year * 12 + (month - 1);
  if (selected === current) {
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }
  return selected < current ? new Date(Date.UTC(year, month, 0)) : new Date(Date.UTC(year, month - 1, 1));
}
