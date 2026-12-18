// How a plan entry shows whether it is paid: an icon left of its name and a
// short line under it, entries grouped "Noch offen" above "Bezahlt" (Edu's
// pick 2026-12-18, replaces the pill under the amount). Client-safe: no Prisma.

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

/** `plan` = no bank data (or the Vorlage): only the due day is known. */
export type StatusKind = "paid" | "overdue" | "partial" | "open" | "plan";
export type StatusTone = "positive" | "warning" | "muted";
export type EntryStatusView = { kind: StatusKind; text: string; tone: StatusTone };

type StatusEntry = { section: string; amount: number; dueDay: number | null; paid: number };

export function entryStatusView(entry: StatusEntry, tracking: EntryTracking): EntryStatusView {
  const income = entry.section === "INCOME";
  const due = entry.dueDay !== null ? `fällig am ${entry.dueDay}.` : null;
  if (!tracking || !tracking.active) return { kind: "plan", text: due ?? "kein Termin", tone: "muted" };

  const today = new Date(`${tracking.today}T00:00:00Z`);
  switch (entryStatus(entry, entry.paid, tracking.month, today)) {
    case "paid":
      return { kind: "paid", text: income ? "eingegangen" : "bezahlt", tone: "positive" };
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

export type StatusGroup<T> = { key: "open" | "done"; title: string; total: number; entries: T[] };

/**
 * Splits a list into "Noch offen" (overdue first, then by due day, items
 * without a day last) and "Bezahlt" / "Eingegangen". Without bank data there
 * is nothing to split: one untitled group in the original order. Empty
 * groups are left out. Totals: open amounts above, plan amounts below.
 */
export function groupByStatus<T extends StatusEntry>(
  entries: T[],
  tracking: EntryTracking,
  section: string,
): StatusGroup<T>[] {
  if (!tracking || !tracking.active) {
    return [{ key: "open", title: "", total: 0, entries }];
  }
  const views = entries.map((e) => ({ e, view: entryStatusView(e, tracking) }));
  const rank = (v: EntryStatusView) => (v.kind === "overdue" ? 0 : 1);
  const open = views
    .filter((x) => x.view.kind !== "paid")
    .sort((a, b) => rank(a.view) - rank(b.view) || (a.e.dueDay ?? 99) - (b.e.dueDay ?? 99))
    .map((x) => x.e);
  const done = views.filter((x) => x.view.kind === "paid").map((x) => x.e);

  const groups: StatusGroup<T>[] = [];
  if (open.length) {
    groups.push({
      key: "open",
      title: "Noch offen",
      total: open.reduce((sum, e) => sum + openAmount(e, e.paid), 0),
      entries: open,
    });
  }
  if (done.length) {
    groups.push({
      key: "done",
      title: section === "INCOME" ? "Eingegangen" : "Bezahlt",
      total: done.reduce((sum, e) => sum + e.amount, 0),
      entries: done,
    });
  }
  return groups;
}

/** Today's date in Berlin as `YYYY-MM-DD`. */
export function berlinToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
}
