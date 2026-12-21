// Suggests plan entries from bookings (pure, client-safe): recurring fixed
// amounts and installments the plan does not know yet. The rhythm comes from
// subscriptions.ts. Loading and turning a booking into an entry:
// plan-from-booking.ts.

import { describes, type EntryCandidate } from "@/lib/entry-match";
import { MAX_INSTALLMENTS, MIN_INSTALLMENTS, type YearMonth } from "@/lib/installments";
import { daysBetween, detectSubscriptions, similarAmount, type Charge } from "@/lib/subscriptions";
import { monthOfIsoDate } from "@/lib/transaction-rules";

/** A booking (money out) as the suggestions need it. */
export type SuggestionBooking = {
  id: string;
  /** merchantNameKey() of the booking. */
  key: string;
  /** Display name of the merchant. */
  name: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** Money out, positive, in cents. */
  cents: number;
  counterparty: string | null;
  purpose: string | null;
  /** The month it counts for, when assigned; else the booking month applies. */
  month: YearMonth | null;
  /** The category it sits in, if any. */
  columnId: string | null;
  /**
   * False for history from before the first plan month: it proves a rhythm,
   * but can't become an entry itself.
   */
  usable: boolean;
};

/** A plan entry that may already cover a merchant. */
export type PlannedEntry = Pick<EntryCandidate, "label" | "matchKey"> & {
  installment: boolean;
  /** Merchant keys of the bookings linked to it. */
  linkedKeys: readonly string[];
};

export type PlanSuggestion = {
  /** "fixed" = the same amount again and again, "installment" = ends some day. */
  kind: "fixed" | "installment";
  /** The newest booking: the one to turn into an entry. */
  transactionId: string;
  key: string;
  /** Prefill for the entry's name (see entryNameFor). */
  name: string;
  /** Prefill for the amount: the newest charge. */
  cents: number;
  /** Prefill for "Wie oft?": every month or every year. Installments: 1. */
  repeatMonths: 1 | 12;
  dueDay: number;
  /** Month of the first installment, or of the first charge seen. */
  first: YearMonth;
  /** "Rate 3 von 12" when the bank text names it, else null. */
  installment: { number: number; count: number } | null;
  /** The category of the newest booking, null while it is in the inbox. */
  columnId: string | null;
  /** Bookings the suggestion is based on. */
  bookings: number;
};

const WORD = String.raw`(?:rate|raten(?:zahlung|kauf|plan)?|teilzahlung|teilbetrag)`;
const SEPARATOR = String.raw`\s*(von|\/)\s*`;
// No further digit, slash or dotted number: "Rate 3/12/2026" is a date.
const END = String.raw`(?!\d|\s*[/.]\s*\d)`;
const NUMBERED = [
  // "Rate 3 von 12", "Rate Nr. 03/12", "Ratenzahlung: 3 von 12"
  new RegExp(String.raw`\b${WORD}\b[\s.:#-]*(?:nr\.?\s*)?(\d{1,3})${SEPARATOR}(\d{1,3})${END}`, "i"),
  // "3. Rate von 12"
  new RegExp(String.raw`(?<![\d/.])(\d{1,3})\.?\s*${WORD}${SEPARATOR}(\d{1,3})${END}`, "i"),
  // "3/12 Rate", "3 von 12 Raten"
  new RegExp(String.raw`(?<![\d/.])(\d{1,3})${SEPARATOR}(\d{1,3})\s*${WORD}\b`, "i"),
];
const INSTALLMENT_WORD = new RegExp(String.raw`\b(?:${WORD}|finanzierung|darlehen|kredit)\b`, "i");

/**
 * The installment a bank text names ("Rate 3 von 12"), or null. "Rate 05/26"
 * in a booking of 2026 is a month, not the 5th of 26.
 */
export function installmentInText(
  text: string | null | undefined,
  bookingDate: string,
): { number: number; count: number } | null {
  if (!text) return null;
  for (const pattern of NUMBERED) {
    const match = pattern.exec(text);
    if (!match) continue;
    const number = Number(match[1]);
    const count = Number(match[3]);
    const year = Number(bookingDate.slice(2, 4));
    if (match[2] === "/" && number <= 12 && Math.abs(count - year) <= 1) continue;
    if (number >= 1 && number <= count && count >= MIN_INSTALLMENTS && count <= MAX_INSTALLMENTS) {
      return { number, count };
    }
  }
  return null;
}

/** Whether a bank text speaks of an installment or a loan at all. */
export function isInstallmentText(text: string | null | undefined): boolean {
  return !!text && INSTALLMENT_WORD.test(text);
}

/**
 * May the plan entry learn the merchant of its booking? Not when most other
 * bookings of that merchant cost something else: an entry for a phone paid
 * off at Amazon must not attract every Amazon order. It still finds its next
 * booking by name or exact amount.
 */
export function isSteadyMerchant(cents: number, otherCents: readonly number[]): boolean {
  const fitting = otherCents.filter((c) => similarAmount(c, cents)).length;
  return otherCents.length === 0 || fitting * 2 > otherCents.length;
}

/**
 * Name for a new entry. Entries also attract bookings by name, so one called
 * just "Amazon" would collect every order there; "Amazon Rate" does not.
 */
export function entryNameFor(merchant: string, kind: PlanSuggestion["kind"], steady: boolean): string {
  if (steady) return merchant;
  return `${merchant} ${kind === "installment" ? "Rate" : "Fixbetrag"}`;
}

/** A numbered installment is over (or the merchant stopped) after this many days without a booking. */
const STALE_AFTER_DAYS = 45;

const monthIndex = ({ year, month }: YearMonth) => year * 12 + (month - 1);
const fromIndex = (i: number): YearMonth => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });
const countsFor = (b: SuggestionBooking) => b.month ?? monthOfIsoDate(b.date);
const textOf = (b: SuggestionBooking) => [b.purpose, b.counterparty].filter(Boolean).join(" ");
const dayOf = (iso: string) => Number(iso.slice(8, 10));

/**
 * The day a charge is due. Banks book a due date on a weekend a little
 * later, so the earliest recent day is closest to it; days far apart (the
 * 31st and the 1st) say nothing, then the newest one counts.
 */
function dueDayOf(datesNewestFirst: readonly string[]): number {
  const days = datesNewestFirst.map(dayOf);
  const earliest = Math.min(...days);
  return Math.max(...days) - earliest <= 5 ? earliest : days[0];
}

function newestFirst(a: SuggestionBooking, b: SuggestionBooking): number {
  return b.date.localeCompare(a.date);
}

/** Installments the bank text numbers. One booking is enough. */
function numberedInstallments(
  numbered: readonly { booking: SuggestionBooking; installment: { number: number; count: number } }[],
  today: string,
): { booking: SuggestionBooking; suggestion: PlanSuggestion }[] {
  const plans = new Map<string, (typeof numbered)[number][]>();
  for (const n of numbered) {
    const plan = `${n.booking.key}|${n.installment.count}|${n.booking.cents}`;
    plans.set(plan, [...(plans.get(plan) ?? []), n]);
  }
  return [...plans.values()].flatMap((plan) => {
    plan.sort((a, b) => newestFirst(a.booking, b.booking));
    const { booking, installment } = plan[0];
    // The last one is paid: nothing left to plan.
    if (installment.number >= installment.count || daysBetween(booking.date, today) > STALE_AFTER_DAYS) return [];
    return {
      booking,
      suggestion: {
        kind: "installment",
        transactionId: booking.id,
        key: booking.key,
        name: booking.name,
        cents: booking.cents,
        repeatMonths: 1,
        dueDay: dueDayOf(plan.slice(0, 3).map((p) => p.booking.date)),
        first: fromIndex(monthIndex(countsFor(booking)) - (installment.number - 1)),
        installment,
        columnId: booking.columnId,
        bookings: plan.length,
      },
    };
  });
}

/** Steady rhythms: per merchant, else per merchant and exact amount. */
function rhythms(
  bookings: readonly SuggestionBooking[],
  today: string,
): { booking: SuggestionBooking; suggestion: PlanSuggestion }[] {
  const charge = (b: SuggestionBooking, key: string): Charge => ({ key, name: b.name, date: b.date, cents: b.cents });
  const perMerchant = detectSubscriptions(bookings.map((b) => charge(b, b.key)), today);
  const found = new Set(perMerchant.map((s) => s.key));
  // Between other purchases (Amazon) the rhythm only shows per exact amount.
  const amountKey = (b: SuggestionBooking) => `${b.key}|${b.cents}`;
  const perAmount = detectSubscriptions(
    bookings.filter((b) => !found.has(b.key)).map((b) => charge(b, amountKey(b))),
    today,
  );
  return [...perMerchant, ...perAmount].flatMap((s) => {
    const newest = s.recent[0];
    const same = bookings.filter((b) => b.key === s.key || amountKey(b) === s.key);
    const booking = same.find((b) => b.date === newest.date && b.cents === newest.cents);
    const oldest = same.find((b) => b.date === s.since);
    if (!booking || !oldest) return [];
    return {
      booking,
      suggestion: {
        kind: s.cadence === "monthly" && isInstallmentText(textOf(booking)) ? "installment" : "fixed",
        transactionId: booking.id,
        key: booking.key,
        name: booking.name,
        cents: s.cents,
        repeatMonths: s.cadence === "monthly" ? 1 : 12,
        dueDay: dueDayOf(s.recent.map((r) => r.date)),
        first: countsFor(oldest),
        installment: null,
        columnId: booking.columnId,
        bookings: s.count,
      },
    };
  });
}

/**
 * Suggests plan entries for steady charges and installments, installments
 * first, then by amount. Left out: merchants the plan covers already (an
 * installment is still suggested when the entry is a plain monthly one, so
 * it can get its end), and fixed amounts of merchants the user marked "Kein
 * Abo" (`hiddenKeys`).
 */
export function suggestPlanEntries(args: {
  bookings: readonly SuggestionBooking[];
  /** Entries of the running and later months and the Monatsgrundlage, plus those with linked bookings. */
  entries: readonly PlannedEntry[];
  hiddenKeys: ReadonlySet<string>;
  /** `YYYY-MM-DD`. */
  today: string;
}): PlanSuggestion[] {
  const { entries, hiddenKeys, today } = args;
  const bookings = args.bookings.filter((b) => b.cents > 0);
  const numbered = bookings.flatMap((booking) => {
    const installment = installmentInText(booking.purpose, booking.date);
    return installment ? [{ booking, installment }] : [];
  });
  const isNumbered = new Set(numbered.map((n) => n.booking.id));

  const covered = (b: SuggestionBooking, kind: PlanSuggestion["kind"]) =>
    entries.some((e) => {
      if (kind === "installment" && !e.installment) return false;
      if (e.linkedKeys.includes(b.key)) return true;
      const tx = { key: b.key, counterparty: b.counterparty, purpose: b.purpose, amount: -b.cents / 100 };
      return describes(e, tx);
    });

  const nameOf = (b: SuggestionBooking, kind: PlanSuggestion["kind"]) => {
    const others = bookings.filter((o) => o.key === b.key && o.id !== b.id).map((o) => o.cents);
    return entryNameFor(b.name, kind, isSteadyMerchant(b.cents, others));
  };

  return [
    ...numberedInstallments(numbered, today),
    ...rhythms(bookings.filter((b) => !isNumbered.has(b.id)), today),
  ]
    .filter(({ booking, suggestion }) => {
      if (!booking.usable || covered(booking, suggestion.kind)) return false;
      return suggestion.kind === "installment" || !hiddenKeys.has(booking.key);
    })
    .map(({ booking, suggestion }) => ({ ...suggestion, name: nameOf(booking, suggestion.kind) }))
    .sort(
      (a, b) =>
        Number(b.kind === "installment") - Number(a.kind === "installment") ||
        b.cents - a.cents ||
        a.name.localeCompare(b.name, "de"),
    );
}
