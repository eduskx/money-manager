// IBANs are never stored. What the app needs them for is telling whether two
// bookings belong to the same account, and a fingerprint answers that too.
// Server only (Node crypto). Database side: iban-fingerprint-db.ts.
//
// The fingerprint is an HMAC, not a plain hash: German IBANs are few enough to
// try them all, so without the key a leaked database would give them away.
// The household is part of it, so nobody can see that two households know the
// same account.

import { createHmac } from "node:crypto";

import { parseEncryptionKey } from "@/lib/bank/config";

/** Marks a fingerprint. No IBAN or card number starts with it. */
export const FINGERPRINT_PREFIX = "#";

const normalize = (value: string) => value.replace(/\s+/g, "").toUpperCase();

/**
 * Stable for as long as the key is. Bank connections already depend on
 * BANK_ENCRYPTION_KEY; a deployment without bank sync only has AUTH_SECRET.
 */
function fingerprintKey(): Buffer | string {
  const key = parseEncryptionKey(process.env.BANK_ENCRYPTION_KEY) ?? process.env.AUTH_SECRET;
  if (!key) throw new Error("Neither BANK_ENCRYPTION_KEY nor AUTH_SECRET is set");
  return key;
}

export function isFingerprint(value: string): boolean {
  return value.startsWith(FINGERPRINT_PREFIX);
}

/**
 * The stored form of an IBAN or card number; null stays null. Applying it
 * twice changes nothing. Upper-case hex, so the comparisons that ignore case
 * and spaces keep working.
 */
export function accountFingerprint(householdId: string, value: string | null | undefined): string | null {
  const account = value ? normalize(value) : "";
  if (!account) return null;
  if (isFingerprint(account)) return account;
  const digest = createHmac("sha256", fingerprintKey())
    .update(`iban\0${householdId}\0${account}`)
    .digest("hex")
    .toUpperCase();
  return FINGERPRINT_PREFIX + digest;
}

/** The last four characters, all that is kept to recognize an own account by. */
export function lastFour(iban: string | null | undefined): string | null {
  const account = iban ? normalize(iban) : "";
  return account.length >= 8 && !isFingerprint(account) ? account.slice(-4) : null;
}
