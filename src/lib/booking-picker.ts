// "Umsatz zuweisen" in a budget sheet (Granola 2026-12-20): every booking of
// the month, to pull into this category, Einnahmen or Rücklagen by hand.
// Client-safe: no Prisma.

/** Where a sheet's bookings live: a category of the month, or a section. */
export type BookingTarget =
  | { kind: "column"; columnId: string }
  | { kind: "section"; section: "INCOME" | "RUECKLAGE" };

export type PickerGroup = "inbox" | "assigned" | "ignored";

export type PickerRow = {
  id: string;
  /** Merchant as the app shows it (own title, own merchant name, bank). */
  merchant: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** Signed like the bank: negative = money out. */
  amount: number;
  group: PickerGroup;
  /** Where it sits now ("Lebensmittel", "Einnahme", "Rücklage"), else null. */
  place: string | null;
};

export const PICKER_GROUP_TITLE: Record<PickerGroup, string> = {
  inbox: "Noch zu prüfen",
  assigned: "Woanders zugeordnet",
  ignored: "Ignoriert",
};

const ORDER: PickerGroup[] = ["inbox", "assigned", "ignored"];

/** The label of an assignment, as the picker names where a booking sits. */
export function placeLabel(
  section: "INCOME" | "EXPENSE" | "RUECKLAGE" | null,
  columnName: string | null,
): string | null {
  if (section === "INCOME") return "Einnahme";
  if (section === "RUECKLAGE") return "Rücklage";
  if (section === "EXPENSE") return columnName;
  return null;
}

/** True when a booking already sits exactly where the sheet would put it. */
export function isAtTarget(
  row: { section: "INCOME" | "EXPENSE" | "RUECKLAGE" | null; columnId: string | null; ignored: boolean },
  target: BookingTarget,
): boolean {
  if (row.ignored) return false;
  return target.kind === "column"
    ? row.section === "EXPENSE" && row.columnId === target.columnId
    : row.section === target.section;
}

const normalize = (s: string) => s.toLocaleLowerCase("de-DE").replace(/\s+/g, " ").trim();

/**
 * Search in the picker: words in merchant or place, or an amount as typed
 * ("13,99" or "13.99" finds 13,99 € in either direction).
 */
export function matchesPickerQuery(row: PickerRow, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  const amount = q.replace(/[€\s]/g, "").replace(/^[+-]/, "");
  if (/^\d+([.,]\d{1,2})?$/.test(amount)) {
    const value = Number(amount.replace(",", "."));
    if (Math.abs(Math.abs(row.amount) - value) < 0.005) return true;
  }
  const hay = normalize(`${row.merchant} ${row.place ?? ""}`);
  return q.split(" ").every((w) => hay.includes(w));
}

/** Groups in a fixed order (inbox first), newest first inside each, empty groups left out. */
export function groupPickerRows(rows: readonly PickerRow[]): { group: PickerGroup; rows: PickerRow[] }[] {
  return ORDER.map((group) => ({
    group,
    rows: rows
      .filter((r) => r.group === group)
      .sort((a, b) => (a.date === b.date ? a.merchant.localeCompare(b.merchant, "de") : b.date.localeCompare(a.date))),
  })).filter((g) => g.rows.length > 0);
}

/** At most this many bookings in one "zuweisen". */
export const MAX_ASSIGN_AT_ONCE = 200;
