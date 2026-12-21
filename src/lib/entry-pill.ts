// How a plan entry shows whether it is paid: an icon left of its name and a
// short line under it (Edu's pick 2026-12-18, replaces the pill under the
// amount). The list keeps its own order. Client-safe: no Prisma.

import { entryStatus, openAmount, type YearMonth } from "@/lib/entry-match";
import { formatEuro } from "@/lib/format";
import { isMonthly, SHORT_MONTHS } from "@/lib/recurrence";

/** Where an entry is shown: a real month with or without bank data, or the Vorlage. */
export type EntryTracking = {
  month: YearMonth;
  /** Today as `YYYY-MM-DD` (Berlin), from the server. */
  today: string;
  /** The household has transactions: only then paid / overdue mean anything. */
  active: boolean;
} | null;

/** `plan` = no bank data (or the Vorlage): only the due day is known. */
export type StatusKind = "paid" | "overdue" | "partial" | "open" | "plan";
export type StatusTone = "positive" | "warning" | "muted";
export type EntryStatusView = { kind: StatusKind; text: string; tone: StatusTone };

type StatusEntry = {
  section: string;
  amount: number;
  dueDay: number | null;
  paid: number;
  repeatMonths?: number | null;
  dueMonth?: number | null;
  /** Ticked as paid by hand. */
  markedPaid?: boolean;
};

export function entryStatusView(entry: StatusEntry, tracking: EntryTracking): EntryStatusView {
  const income = entry.section === "INCOME";
  // A quarterly or yearly item names the month: "fällig am 20. Dez".
  const rare =
    tracking && !isMonthly({ repeatMonths: entry.repeatMonths ?? null, dueMonth: entry.dueMonth ?? null })
      ? ` ${SHORT_MONTHS[tracking.month.month - 1]}`
      : "";
  const due = entry.dueDay !== null ? `fällig am ${entry.dueDay}.${rare}` : null;
  if (!tracking || !tracking.active) return { kind: "plan", text: due ?? "kein Termin", tone: "muted" };

  const today = new Date(`${tracking.today}T00:00:00Z`);
  switch (entryStatus(entry, entry.paid, tracking.month, today)) {
    case "paid":
      return {
        kind: "paid",
        text: entry.markedPaid ? "von Hand abgehakt" : income ? "eingegangen" : "bezahlt",
        tone: "positive",
      };
    case "overdue":
      return {
        kind: "overdue",
        text: `${due} · ${income ? "noch nicht da" : "überfällig"}`,
        tone: "warning",
      };
    case "partial":
      return { kind: "partial", text: `${formatEuro(openAmount(entry, entry.paid))} offen`, tone: "muted" };
    default:
      return { kind: "open", text: due ?? "kein Termin", tone: "muted" };
  }
}

/**
 * What is still open in a sheet: the open amounts of every entry that is not
 * paid yet. Only meaningful with bank data, otherwise null. Shown as one line
 * above the list, which keeps the household's own order (Edu, 2026-12-19:
 * grouping "Noch offen" / "Bezahlt" reshuffled the list).
 */
export function openTotal(entries: StatusEntry[], tracking: EntryTracking): number | null {
  if (!tracking || !tracking.active) return null;
  return entries
    .filter((e) => entryStatusView(e, tracking).kind !== "paid")
    .reduce((sum, e) => sum + openAmount(e, e.paid), 0);
}

/**
 * Splits a sheet's entries for "Plan und Ist in einer Liste" (Edu's pick B,
 * 2026-12-21): with bank data a paid entry is shown only as the pill on its
 * booking, so the sheet lists just what is still expected. Each part keeps
 * the household's own order. Without bank data everything is expected.
 */
export function splitPaid<T extends StatusEntry>(
  entries: T[],
  tracking: EntryTracking,
): { expected: T[]; paid: T[] } {
  if (!tracking || !tracking.active) return { expected: entries, paid: [] };
  const expected: T[] = [];
  const paid: T[] = [];
  for (const e of entries) (entryStatusView(e, tracking).kind === "paid" ? paid : expected).push(e);
  return { expected, paid };
}

/** Today's date in Berlin as `YYYY-MM-DD`. */
export function berlinToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
}
