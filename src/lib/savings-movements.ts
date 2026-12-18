// A savings account as ONE list of movements (simplify S4, Edu 2026-12-17).
// Client-safe: no Prisma import.
//
// Storage stays as it was (nothing moved): deposits live in the account's
// EINNAHMEN block, withdrawals in its AUSGABEN block. This module turns both
// into signed movements and groups them for the list: by month when the
// movement has a day, by year for entries typed in before S4 (they only
// know their year).

export type MovementDirection = "in" | "out";

export type Movement = {
  id: string;
  label: string;
  /** Signed: positive = deposit, negative = withdrawal. */
  amount: number;
  formula: string | null;
  /** Day of the movement as "YYYY-MM-DD", null for old year-only entries. */
  date: string | null;
  /** Year it counts for (old entries: the only time information). */
  year: number | null;
  createdAt: Date;
  /** Came from a plan reserve in Budget. */
  fromBudget: boolean;
  /** Booked by the app from a bank booking (not by a tap). */
  fromBank: boolean;
  /** Extra caption, e.g. what the budget made of a transfer. */
  note?: string | null;
  /** A booking of a linked bank account: shown, never edited. */
  locked?: boolean;
};

export type MovementGroup = {
  /** "2026-12" for a month, "2026" for undated entries of a year. */
  key: string;
  title: string;
  /** Net change of the group (signed). */
  total: number;
  movements: Movement[];
};

const MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];

/** Sort key: months of a year first (newest on top), then its undated entries. */
function sortKey(m: Movement): number {
  if (m.date) {
    const [y, mo] = m.date.split("-").map(Number);
    return y * 100 + mo;
  }
  return (m.year ?? 0) * 100;
}

/**
 * Groups movements for the list, newest group first. Inside a group the
 * newest day comes first; same day (or no day) by when it was typed in.
 */
export function groupMovements(movements: Movement[]): MovementGroup[] {
  const sorted = [...movements].sort(
    (a, b) =>
      sortKey(b) - sortKey(a) ||
      (b.date ?? "").localeCompare(a.date ?? "") ||
      b.createdAt.getTime() - a.createdAt.getTime(),
  );
  const datedYears = new Set(sorted.filter((m) => m.date).map((m) => m.date!.slice(0, 4)));

  const groups: MovementGroup[] = [];
  for (const m of sorted) {
    const key = m.date ? m.date.slice(0, 7) : String(m.year ?? "ohne Jahr");
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      group = { key, title: groupTitle(key, datedYears), total: 0, movements: [] };
      groups.push(group);
    }
    group.movements.push(m);
    group.total = round2(group.total + m.amount);
  }
  return groups;
}

function groupTitle(key: string, datedYears: Set<string>): string {
  if (/^\d{4}-\d{2}$/.test(key)) {
    const [y, m] = key.split("-").map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }
  // Old entries of a year that also has dated ones: say why they stand apart.
  return datedYears.has(key) ? `${key}, ohne Datum` : key;
}

/** "16. Dez." for "2026-12-16". */
export function shortDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  const short = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
  return `${d}. ${short[m - 1]}`;
}

/** The small line under a movement's name. */
export function movementCaption(m: Movement): string {
  const parts: string[] = [];
  if (m.date) parts.push(shortDate(m.date));
  if (m.fromBudget) parts.push(m.fromBank ? "aus dem Budget, per Bank" : "aus dem Budget");
  if (m.note) parts.push(m.note);
  return parts.join(" · ");
}

// ---------------------------------------------------------------------------
// Plan reserves waiting to be paid in
// ---------------------------------------------------------------------------

export type YearMonth = { year: number; month: number };

export type Reserve = {
  entryId: string;
  label: string;
  amount: number;
  year: number;
  month: number;
  /** Already booked as a deposit on the account. */
  deposited: boolean;
};

/**
 * Reserves the account page asks about ("Eingezahlt?"): this month's and
 * last month's, not yet booked, with an amount. Older ones are not asked
 * again; a person can still type them in by hand. Newest first.
 */
export function pendingReserves(reserves: Reserve[], now: YearMonth): Reserve[] {
  const prev = now.month === 1 ? { year: now.year - 1, month: 12 } : { year: now.year, month: now.month - 1 };
  const asked = (r: Reserve) =>
    (r.year === now.year && r.month === now.month) || (r.year === prev.year && r.month === prev.month);
  return reserves
    .filter((r) => !r.deposited && r.amount > 0 && asked(r))
    .sort((a, b) => b.year - a.year || b.month - a.month || a.label.localeCompare(b.label, "de"));
}

/**
 * Day of a deposit confirmed by a tap: today, but never after the end of the
 * reserve's month (confirming November's reserve in December books it on
 * 30 November). `today` is "YYYY-MM-DD" in Berlin.
 */
export function depositDate(reserve: YearMonth, today: string): string {
  const last = new Date(Date.UTC(reserve.year, reserve.month, 0)).getUTCDate();
  const end = `${reserve.year}-${String(reserve.month).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
  return today < end ? today : end;
}

const berlinDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** "YYYY-MM-DD" of a moment in Berlin, where the app's users live. */
export function dayInBerlin(date: Date): string {
  return berlinDay.format(date);
}

/** A valid calendar day "YYYY-MM-DD" between 2000 and 2100, else null. */
export function parseDay(raw: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split("-").map(Number);
  if (y < 2000 || y > 2100) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? raw : null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
