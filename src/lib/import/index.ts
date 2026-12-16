// Entry point of the CSV import: detect the format, then parse.
// Client-safe, so the file can be parsed in the browser for a preview
// and again on the server before anything is stored.

import { looksLikeDkb, parseDkb } from "./dkb";
import { looksLikePaypal, parsePaypal } from "./paypal";
import { ImportFormatError, type ParseResult } from "./types";

export { decodeCsvBytes } from "./csv";
export * from "./types";

/**
 * Largest export we accept: a year of a busy account is a few hundred KB.
 * Server actions need a body limit above this (next.config.ts).
 */
export const MAX_IMPORT_BYTES = 1_500_000;

type Parser = {
  matches: (text: string) => boolean;
  parse: (text: string) => ParseResult;
};

/** Add a bank here: a cheap header check plus its parser. */
const PARSERS: Parser[] = [
  { matches: looksLikeDkb, parse: parseDkb },
  { matches: looksLikePaypal, parse: parsePaypal },
];

/** Parses any supported export. Throws `ImportFormatError` otherwise. */
export function parseStatement(text: string): ParseResult {
  const parser = PARSERS.find((p) => p.matches(text));
  if (!parser) {
    throw new ImportFormatError(
      "Dieses Dateiformat kennen wir noch nicht. Unterstützt: DKB (Girokonto, Kreditkarte) und PayPal.",
    );
  }
  return parser.parse(text);
}
