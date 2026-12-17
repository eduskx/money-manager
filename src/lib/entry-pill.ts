// The small status pill under a plan entry's amount (variant C, Edu's pick
// 2026-12-17). Client-safe: no Prisma.

import { entryStatus, openAmount, type YearMonth } from "@/lib/entry-match";
import { formatEuro } from "@/lib/format";

/** Where an entry is shown: a real month with or without bank data, or the Vorlage. */
export type EntryTracking = {
  month: YearMonth;
  /** Today as `YYYY-MM-DD` (Berlin), from the server. */
  today: string;
  /** The household has transactions: only then paid / overdue mean anything. */
  active: boolean;
} | null;

export type PillTone = "positive" | "warning" | "muted";
export type EntryPill = { text: string; tone: PillTone };

export function entryPill(
  entry: { section: string; amount: number; dueDay: number | null; paid: number },
  tracking: EntryTracking,
): EntryPill {
  const due = entry.dueDay !== null ? `fällig am ${entry.dueDay}.` : null;
  if (!tracking || !tracking.active) return { text: due ?? "Termin", tone: "muted" };

  const today = new Date(`${tracking.today}T00:00:00Z`);
  switch (entryStatus(entry, entry.paid, tracking.month, today)) {
    case "paid":
      return { text: entry.section === "INCOME" ? "eingegangen" : "bezahlt", tone: "positive" };
    case "overdue":
      return { text: entry.section === "INCOME" ? "noch nicht da" : "überfällig", tone: "warning" };
    case "partial":
      return { text: `${formatEuro(openAmount(entry, entry.paid))} offen`, tone: "muted" };
    default:
      return { text: due ?? "offen", tone: "muted" };
  }
}

/** Today's date in Berlin as `YYYY-MM-DD`. */
export function berlinToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
}
