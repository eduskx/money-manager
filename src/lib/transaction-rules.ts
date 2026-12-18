// Pure rules behind the transaction inbox: which merchant a transaction
// belongs to, and where a categorization rule puts it.
// Client-safe: no Prisma, no Node APIs. The database side lives in
// src/lib/transactions.ts.

/** A section a transaction can be assigned to (mirrors Prisma's `Section`). */
export type AssignSection = "INCOME" | "EXPENSE" | "RUECKLAGE";

/** What a rule (or a manual tap) does with a transaction. */
export type RuleTarget =
  | { ignore: true }
  | { ignore: false; section: "INCOME" | "RUECKLAGE" }
  | { ignore: false; section: "EXPENSE"; columnName: string };

/** The resolved assignment inside one concrete month. */
export type Assignment =
  | { ignored: true }
  | { ignored: false; section: AssignSection; columnId: string | null };

// Words that say nothing about the merchant: legal forms, store suffixes,
// and the "sagt danke" that REWE and others print on card statements.
const NOISE = new Set([
  "ag",
  "co",
  "danke",
  "de",
  "ek",
  "eg",
  "filiale",
  "gmbh",
  "inc",
  "kg",
  "ltd",
  "markt",
  "mbh",
  "ohg",
  "sagt",
  "sarl",
  "sa",
  "se",
  "und",
  "ug",
]);

// Payment services that sit between the payer and the real merchant. A rule
// on "PayPal" would send every PayPal purchase into one column, so these
// only get a key when the purpose names the merchant.
const INTERMEDIARIES = /\b(paypal|klarna|sofort|giropay|stripe|adyen)\b/i;

// DKB books PayPal direct debits as "… Ihr Einkauf bei <Händler>".
const PURCHASE_AT = /ihr einkauf bei\s+(.+)$/i;

/** At most this many significant words make up a key. */
const KEY_WORDS = 2;

/**
 * Normalized merchant key: lower case, letters only, noise words dropped,
 * the first two significant words. "REWE Markt GmbH" and "REWE SAGT DANKE
 * 4711" both become "rewe"; "Deutsche Bahn" stays apart from "Deutsche
 * Bank AG". Returns null when nothing meaningful is left. `maxWords`
 * keeps more words (plan matching reads the whole text).
 */
export function normalizeMerchant(
  text: string | null | undefined,
  maxWords: number = KEY_WORDS,
): string | null {
  if (!text) return null;
  const words = text
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // ä → a, so "Bäcker" and "Baecker" are close
    .replace(/[^a-z]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !NOISE.has(w));
  if (words.length === 0) return null;
  return words.slice(0, maxWords).join(" ");
}

/**
 * The key a rule is stored under for this transaction. Uses the
 * counterparty, except for payment services, where only a merchant named in
 * the purpose counts. Null means: no rule can be learned or applied.
 */
export function merchantKey(
  counterparty: string | null | undefined,
  purpose: string | null | undefined,
): string | null {
  if (counterparty && INTERMEDIARIES.test(counterparty)) {
    const merchant = purpose?.match(PURCHASE_AT)?.[1];
    return normalizeMerchant(merchant);
  }
  return normalizeMerchant(counterparty);
}

/**
 * Name to show for a transaction: the real merchant for PayPal debits
 * ("Beispiel Shop" instead of "PayPal Europe S.a.r.l. et Cie S.C.A").
 */
export function displayName(
  counterparty: string | null | undefined,
  purpose: string | null | undefined,
): string | null {
  if (counterparty && INTERMEDIARIES.test(counterparty)) {
    const merchant = purpose?.match(PURCHASE_AT)?.[1]?.trim();
    if (merchant) return merchant;
  }
  return counterparty?.trim() || null;
}

/**
 * Key a household's own merchant name is stored under: the rule key, else
 * the counterparty alone, so a PayPal debit without a named shop can still
 * be called "PayPal". The subscriptions group charges by the same key.
 */
export function merchantNameKey(
  counterparty: string | null | undefined,
  purpose: string | null | undefined,
): string | null {
  return merchantKey(counterparty, purpose) ?? normalizeMerchant(counterparty);
}

/** Own merchant names of a household, by `merchantNameKey`. */
export type MerchantNames = ReadonlyMap<string, string>;

/** Longest own merchant name. */
export const MAX_MERCHANT_NAME = 40;

/**
 * Cleans a typed merchant name: trimmed, inner whitespace collapsed. Null
 * when nothing is left or it is too long; an empty name means "use the
 * bank's name again".
 */
export function cleanMerchantName(input: string): string | null {
  const name = input.replace(/\s+/g, " ").trim();
  return name.length > 0 && name.length <= MAX_MERCHANT_NAME ? name : null;
}

/**
 * Title of a transaction: the household's own name for the merchant, else
 * `displayName`, else the purpose or booking text.
 */
export function transactionTitle(
  t: { counterparty: string | null; purpose: string | null; bookingText: string | null },
  names: MerchantNames,
): string {
  const key = merchantNameKey(t.counterparty, t.purpose);
  const own = key ? names.get(key) : undefined;
  return own ?? displayName(t.counterparty, t.purpose) ?? t.purpose ?? t.bookingText ?? "Unbekannt";
}

/**
 * The column whose typical amount is closest to `amount` (median, compared
 * on a log scale: 5 € vs 50 € is as far as 50 € vs 500 €). Used for the
 * inbox suggestion when the merchant is new: a 4,80 € bakery lands next to
 * the groceries rather than next to the rent. Null without history.
 */
export function closestColumnByAmount(amount: number, history: ReadonlyMap<string, number[]>): string | null {
  const target = Math.log(Math.max(Math.abs(amount), 0.01));
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const [name, amounts] of history) {
    if (amounts.length === 0) continue;
    const sorted = amounts.map((a) => Math.abs(a)).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const distance = Math.abs(Math.log(Math.max(median, 0.01)) - target);
    if (distance < bestDistance) {
      best = name;
      bestDistance = distance;
    }
  }
  return best;
}

/** `YYYY-MM-DD` → its budget month. */
export function monthOfIsoDate(iso: string): { year: number; month: number } {
  const [year, month] = iso.split("-").map(Number);
  return { year, month };
}

/** Finds a column by name, ignoring case and surrounding spaces. */
export function findColumnByName<T extends { name: string }>(
  columns: readonly T[],
  name: string,
): T | null {
  const wanted = name.trim().toLocaleLowerCase("de-DE");
  return columns.find((c) => c.name.trim().toLocaleLowerCase("de-DE") === wanted) ?? null;
}

/**
 * Where a rule puts a transaction in a given month. Null when the month has
 * no column of that name (renamed or deleted): the transaction then stays
 * in the inbox instead of landing somewhere wrong.
 */
export function resolveTarget(
  target: RuleTarget,
  columns: readonly { id: string; name: string }[],
): Assignment | null {
  if (target.ignore) return { ignored: true };
  if (target.section !== "EXPENSE") {
    return { ignored: false, section: target.section, columnId: null };
  }
  const column = findColumnByName(columns, target.columnName);
  return column ? { ignored: false, section: "EXPENSE", columnId: column.id } : null;
}

/**
 * Turns a stored rule row into a target. Rows that do not make sense
 * (EXPENSE without a column name, no section) yield null and are skipped.
 */
export function ruleTarget(rule: {
  ignore: boolean;
  section: AssignSection | null;
  columnName: string | null;
}): RuleTarget | null {
  if (rule.ignore) return { ignore: true };
  if (rule.section === "EXPENSE") {
    return rule.columnName ? { ignore: false, section: "EXPENSE", columnName: rule.columnName } : null;
  }
  if (rule.section === "INCOME" || rule.section === "RUECKLAGE") {
    return { ignore: false, section: rule.section };
  }
  return null;
}

/**
 * Money that counts for the budget, as a positive number per section: an
 * expense of -12,50 € counts 12,50 €, a refund of +5 € in the same column
 * lowers it by 5 €. Income is counted as booked (+).
 */
export function actualAmount(section: AssignSection, signedAmount: number): number {
  return section === "INCOME" ? signedAmount : -signedAmount;
}
