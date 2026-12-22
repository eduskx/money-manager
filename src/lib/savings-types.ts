// Savings account types: wording, icons keys and the overview subtitle.
// Client-safe (no Prisma import): the type union mirrors the Prisma enum
// `SavingsAccountType`, so client components can use it too.
//
// The type never changes the math. Every account's balance is
// Σ Einnahmen − Σ Ausgaben (see tagesgeld.ts). The type only changes what the
// app calls things and what the tile says under the balance (Edu, 2026-12-17:
// no trend line, no percentages, the entries are typed in by hand).

export const SAVINGS_ACCOUNT_TYPES = ["TAGESGELD", "DEPOT", "GOAL"] as const;
export type SavingsAccountType = (typeof SAVINGS_ACCOUNT_TYPES)[number];

export function isSavingsAccountType(value: unknown): value is SavingsAccountType {
  return typeof value === "string" && (SAVINGS_ACCOUNT_TYPES as readonly string[]).includes(value);
}

export type SavingsTypeInfo = {
  /** Name of the type, shown in the picker and the account settings. */
  label: string;
  /** One line under the label in the picker. */
  description: string;
  /** Name of a new account of this type (renamed later in its settings). */
  defaultName: string;
  /** Labels of the two per-year blocks. */
  inLabel: string;
  outLabel: string;
  /** The two buttons on the account page (simplify S4). */
  inAction: string;
  outAction: string;
};

export const SAVINGS_TYPE_INFO: Record<SavingsAccountType, SavingsTypeInfo> = {
  TAGESGELD: {
    label: "Tagesgeld",
    description: "Einzahlungen, Zinsen und Abhebungen",
    defaultName: "Tagesgeld",
    inLabel: "Einnahmen",
    outLabel: "Ausgaben",
    inAction: "Einzahlen",
    outAction: "Abheben",
  },
  DEPOT: {
    label: "Depot",
    description: "ETF oder Aktien: du trägst ein, was du einzahlst",
    defaultName: "ETF-Depot",
    inLabel: "Einzahlungen",
    outLabel: "Auszahlungen",
    inAction: "Einzahlen",
    outAction: "Auszahlen",
  },
  GOAL: {
    label: "Sparziel",
    description: "Notgroschen, Urlaub: mit Zielbetrag",
    defaultName: "Notgroschen",
    inLabel: "Einzahlungen",
    outLabel: "Auszahlungen",
    inAction: "Einzahlen",
    outAction: "Auszahlen",
  },
};

/** Upper bound for a goal's target amount (fits Decimal(12,2) with room). */
export const MAX_SAVINGS_TARGET = 100_000_000;

const SHORT_MONTHS = [
  "Jan.", "Feb.", "März", "Apr.", "Mai", "Juni",
  "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez.",
];

/** "Dez." for 12. `month` is 1..12. */
export function shortMonthName(month: number): string {
  return SHORT_MONTHS[month - 1] ?? "";
}

const wholeEuro = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});
const centEuro = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
});

/** "3.000 €", or "12,50 €" when there are cents. For short subtitles. */
export function formatEuroShort(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? wholeEuro.format(rounded) : centEuro.format(rounded);
}

/** "+120 €" / "−45,50 €" (real minus sign, readable for screen readers). */
export function formatSignedEuro(value: number): string {
  const abs = formatEuroShort(Math.abs(value));
  return value < 0 ? `−${abs}` : `+${abs}`;
}

export type SubtitleInput = {
  type: SavingsAccountType;
  targetAmount: number | null;
  /** Net change (in − out) of this year's entries created this month. */
  monthDelta: number;
  /** Net change of the entries booked for this year. */
  yearDelta: number;
  /** Current year and month (1..12), in the app's time zone. */
  year: number;
  month: number;
};

/**
 * The line under the balance on the overview tile:
 * - Tagesgeld: what changed this month ("+120 € im Dez."), else this year.
 * - Depot: the balance is what was paid in, so the line says so, plus this
 *   year's net deposits. No performance: the app does not know market prices.
 * - Sparziel: the target ("Ziel 3.000 €"), or an invitation to set one.
 */
export function accountSubtitle(input: SubtitleInput): string {
  const { type, targetAmount, monthDelta, yearDelta, year, month } = input;
  switch (type) {
    case "GOAL":
      return targetAmount !== null && targetAmount > 0
        ? `Ziel ${formatEuroShort(targetAmount)}`
        : "Noch kein Ziel";
    case "DEPOT":
      return yearDelta !== 0
        ? `eingezahlt · ${formatSignedEuro(yearDelta)} in ${year}`
        : "eingezahlt";
    case "TAGESGELD":
      if (monthDelta !== 0) return `${formatSignedEuro(monthDelta)} im ${shortMonthName(month)}`;
      if (yearDelta !== 0) return `${formatSignedEuro(yearDelta)} in ${year}`;
      return `Keine Bewegung in ${year}`;
  }
}

const berlinYearMonth = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "numeric",
});

/** Year and month (1..12) of a date in Berlin, where the app's users live. */
export function yearMonthInBerlin(date: Date): { year: number; month: number } {
  const parts = berlinYearMonth.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month") };
}

export type DeltaEntry = {
  /** +1 for Einnahmen, −1 for Ausgaben. */
  sign: 1 | -1;
  amount: number;
  /** Year the entry is booked for (Einnahmen/Ausgaben always have one). */
  year: number | null;
  createdAt: Date;
  /** Day of the movement ("YYYY-MM-DD"); null for entries from before S4. */
  date?: string | null;
};

/**
 * This month's and this year's net change of an account. The entries have a
 * year but no month, so "this month" means: booked for this year AND typed in
 * this month. Backfilling an old year never counts as this month. Movements
 * with a day (since S4) count by that day.
 */
export function accountDeltas(
  entries: DeltaEntry[],
  now: { year: number; month: number },
): { monthDelta: number; yearDelta: number } {
  let monthDelta = 0;
  let yearDelta = 0;
  for (const e of entries) {
    const value = e.sign * e.amount;
    if (e.date) {
      // A dated movement says itself when it happened.
      const [y, m] = e.date.split("-").map(Number);
      if (y !== now.year) continue;
      yearDelta += value;
      if (m === now.month) monthDelta += value;
      continue;
    }
    if (e.year !== now.year) continue;
    yearDelta += value;
    const created = yearMonthInBerlin(e.createdAt);
    if (created.year === now.year && created.month === now.month) monthDelta += value;
  }
  return { monthDelta: round2(monthDelta), yearDelta: round2(yearDelta) };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
