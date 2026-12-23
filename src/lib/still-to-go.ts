// "Geht noch raus" (Edu's pick A, 2026-12-23): every single thing behind the
// hero's "x € gehen noch raus". The list always adds up to exactly that
// number (`openOfColumn` per category plus the open Rücklagen), so where the
// entries alone say something else, a correction row explains the rest.
// Client-safe: no Prisma.

import { dueDate, entryStatus, openAmount, type YearMonth } from "@/lib/entry-match";
import { openOfColumn, type ColumnMoney } from "@/lib/forecast";
import { formatEuro } from "@/lib/format";
import { SHORT_MONTHS } from "@/lib/recurrence";

type OpenEntry = {
  id: string;
  label: string;
  amount: number;
  dueDay: number | null;
  /** What counts as paid, a tick by hand included. */
  paid: number;
  /** The money really linked, without the tick. */
  linked: number;
};

export type StillToGoColumn = ColumnMoney & {
  id: string;
  name: string;
  /** What stands for the category (`categoryIcon`). */
  icon: string;
  /** Set = a Richtwert: its rest is set aside, not a list of entries. */
  budgetLimit: number | null;
  estimateWeekly: number | null;
  /** Weekly Richtwert in the running month: weeks that still have money set aside. */
  weeksLeft?: number;
  entries: readonly OpenEntry[];
};

export type StillToGoItem = {
  id: string;
  icon: string;
  label: string;
  detail: string;
  /** Its due day has passed. */
  overdue: boolean;
  /** Negative only in "spent": already out, but at no entry. */
  amount: number;
};

export type StillToGoGroupKey = "dated" | "undated" | "reserves" | "estimates" | "spent";
export type StillToGoGroup = { key: StillToGoGroupKey; total: number; items: StillToGoItem[] };
export type StillToGo = { total: number; groups: StillToGoGroup[] };

export type StillToGoInput = {
  columns: readonly StillToGoColumn[];
  reserves: { name: string; icon: string; plan: number; actual: number; entries: readonly OpenEntry[] };
  month: YearMonth;
  /** Local calendar date in its UTC fields, like `entryStatus`. */
  today: Date;
};

const round = (n: number) => Math.round(n * 100) / 100;
const sum = (items: readonly { amount: number }[]) => round(items.reduce((s, i) => s + i.amount, 0));

/** The open entries of one category (or the Rücklagen), brought to `open`. */
function openEntries(
  source: { id: string; name: string; icon: string; entries: readonly OpenEntry[]; reserve?: boolean },
  open: number,
  { month, today }: StillToGoInput,
): { dated: (StillToGoItem & { day: number })[]; undated: StillToGoItem[]; spent: StillToGoItem[] } {
  const dated: (StillToGoItem & { day: number })[] = [];
  const undated: StillToGoItem[] = [];
  const spent: StillToGoItem[] = [];

  for (const e of source.entries) {
    const status = entryStatus(e, e.paid, month, today);
    if (status === "paid") continue;
    const item = { id: e.id, icon: source.icon, label: e.label, amount: openAmount(e, e.paid) };
    const rest = e.paid > 0 ? ` · Rest von ${formatEuro(e.amount)}` : "";
    if (e.dueDay === null) {
      undated.push({ ...item, overdue: false, detail: `${source.reserve ? "noch nicht überwiesen" : source.name}${rest}` });
      continue;
    }
    const day = dueDate(month, e.dueDay).getUTCDate();
    const overdue = status === "overdue";
    const when = overdue
        ? `fällig am ${day}. · überfällig`
        : day === today.getUTCDate() && month.month === today.getUTCMonth() + 1
          ? "heute fällig"
          : `am ${day}. ${SHORT_MONTHS[month.month - 1]}`;
    dated.push({ ...item, day, overdue, detail: `${when}${rest}` });
  }

  let rest = round(open - sum(dated) - sum(undated));
  // Ticked by hand, but no booking took the money yet: the hero still counts it.
  for (const e of source.entries) {
    if (rest <= 0) break;
    const waiting = round(openAmount(e, e.linked) - openAmount(e, e.paid));
    if (e.amount <= 0 || waiting <= 0) continue;
    const amount = Math.min(waiting, rest);
    undated.push({
      id: e.id,
      icon: source.icon,
      label: e.label,
      detail: "abgehakt, aber noch nicht abgebucht",
      overdue: false,
      amount,
    });
    rest = round(rest - amount);
  }
  const correction = { id: `rest-${source.id}`, icon: source.icon, label: source.name, overdue: false, amount: rest };
  if (rest > 0) {
    // A deposit booked by hand under Sparen pays a reserve, but the bank has
    // not moved the money: name those reserves instead of the category.
    const paid = source.reserve ? source.entries.filter((e) => e.linked > 0).map((e) => e.label) : [];
    undated.push(
      paid.length > 0
        ? { ...correction, label: paid.join(", "), detail: "eingezahlt, Überweisung fehlt noch" }
        : { ...correction, detail: "noch eingeplant" },
    );
  }
  if (rest < 0) spent.push({ ...correction, detail: "Umsätze, die zu keinem offenen Eintrag gehören" });
  return { dated, undated, spent };
}

/**
 * Everything that still goes out this month: entries with a due day (by day,
 * so the overdue ones lead), without one, the Rücklagen, and what Richtwerte
 * still set aside. "spent" takes away money that is already out but belongs
 * to no open entry, so the total stays the hero's number.
 */
export function stillToGo(input: StillToGoInput): StillToGo {
  const dated: (StillToGoItem & { day: number })[] = [];
  const undated: StillToGoItem[] = [];
  const estimates: StillToGoItem[] = [];
  const spent: StillToGoItem[] = [];

  for (const c of input.columns) {
    const open = openOfColumn(c);
    if (c.budgetLimit !== null) {
      if (open <= 0) continue;
      const weeks = c.weeksLeft ?? 0;
      estimates.push({
        id: c.id,
        icon: c.icon,
        label: c.name,
        detail:
          c.estimateWeekly !== null && weeks > 0
            ? `${weeks === 1 ? "noch 1 Woche" : `noch ${weeks} Wochen`} · ${formatEuro(c.estimateWeekly)} pro Woche`
            : `${formatEuro(c.actual)} von ${formatEuro(c.plan)} ausgegeben`,
        overdue: false,
        amount: open,
      });
      continue;
    }
    const part = openEntries(c, open, input);
    dated.push(...part.dated);
    undated.push(...part.undated);
    spent.push(...part.spent);
  }

  const { reserves } = input;
  const part = openEntries(
    {
      id: "ruecklagen",
      name: reserves.name,
      icon: reserves.icon,
      entries: reserves.entries,
      reserve: true,
    },
    openOfColumn(reserves),
    input,
  );
  spent.push(...part.spent);

  const byDay = (a: { day: number }, b: { day: number }) => a.day - b.day;
  const lists: Record<StillToGoGroupKey, StillToGoItem[]> = {
    dated: dated.sort(byDay),
    undated,
    reserves: [...part.dated.sort(byDay), ...part.undated],
    estimates,
    spent,
  };
  const groups = (Object.keys(lists) as StillToGoGroupKey[])
    .filter((key) => lists[key].length > 0)
    .map((key) => ({ key, items: lists[key], total: sum(lists[key]) }));
  return { total: round(groups.reduce((s, g) => s + g.total, 0)), groups };
}
