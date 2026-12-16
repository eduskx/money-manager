// Parsing of German-formatted dates and amounts in bank exports.
// Client-safe.

/**
 * German amount to signed integer cents: "-1.234,56" -> -123456.
 * Accepts a trailing or leading currency sign ("12,34 €"), a leading "+",
 * and no thousands separators. Returns null for anything else, so a
 * malformed cell is reported instead of silently becoming 0.
 */
export function parseGermanAmountMinor(input: string): number | null {
  const cleaned = input.replace(/[€\s ]/g, "").replace(/^\+/, "");
  const match = /^(-?)(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const [, sign, whole, fraction = ""] = match;
  const cents =
    Number(whole.replace(/\./g, "")) * 100 + Number(fraction.padEnd(2, "0"));
  return sign === "-" && cents !== 0 ? -cents : cents;
}

/**
 * German date to ISO: "05.03.24" or "05.03.2024" -> "2024-03-05".
 * Two-digit years are 2000-2099 (exports cover recent activity only).
 * Returns null for invalid dates such as 31.02.
 */
export function parseGermanDate(input: string): string | null {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(input.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Empty cell -> null, everything else trimmed. */
export function textOrNull(value: string): string | null {
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed === "" ? null : trimmed;
}

/** IBAN without spaces, upper case; null if empty. */
export function normalizeIban(value: string): string | null {
  const compact = value.replace(/\s+/g, "").toUpperCase();
  return compact === "" ? null : compact;
}
