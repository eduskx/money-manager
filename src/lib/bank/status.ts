// State of a bank connection, for the UI and the sync. Client-safe.

/** Renewal is offered this long before the consent ends. */
export const RENEW_WARNING_DAYS = 14;

/** Longest consent we ask for, even if a bank allows more (PSD2: 180 days). */
export const MAX_CONSENT_DAYS = 180;

const DAY_MS = 24 * 60 * 60 * 1000;

export type ConnectionState =
  | { kind: "active"; daysLeft: number }
  | { kind: "expiring"; daysLeft: number }
  | { kind: "expired" };

export function connectionState(
  c: { validUntil: Date; invalidSince: Date | null },
  now: Date = new Date(),
): ConnectionState {
  if (c.invalidSince || c.validUntil.getTime() <= now.getTime()) return { kind: "expired" };
  const daysLeft = Math.ceil((c.validUntil.getTime() - now.getTime()) / DAY_MS);
  return daysLeft <= RENEW_WARNING_DAYS ? { kind: "expiring", daysLeft } : { kind: "active", daysLeft };
}

/**
 * End of the consent to ask for: the bank's maximum (seconds, from
 * GET /aspsps), capped at MAX_CONSENT_DAYS, minus an hour so the request
 * never exceeds what the bank accepts because of clock skew.
 */
export function consentValidUntil(maxSeconds: number | null | undefined, now: Date = new Date()): Date {
  const capMs = MAX_CONSENT_DAYS * DAY_MS;
  const bankMs = maxSeconds ? maxSeconds * 1000 : 90 * DAY_MS;
  return new Date(now.getTime() + Math.min(capMs, bankMs) - 60 * 60 * 1000);
}

/** `YYYY-MM-DD` of a date, `days` later (negative = earlier), in UTC. */
export function isoDay(date: Date, days = 0): string {
  return new Date(date.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Where the next fetch of an account starts.
 * - Synced before: a few days before the latest stored booking, because
 *   banks sometimes book late with an earlier date. Dedup absorbs the overlap.
 * - First sync after a CSV import of the same account: the day after the
 *   CSV's last booking, so the two sources never overlap (their ids differ).
 * - Otherwise a year back; the bank returns what it has (often 90 days).
 */
export function fetchStart(args: {
  syncedThrough: Date | null;
  csvThrough: Date | null;
  now?: Date;
}): string {
  const now = args.now ?? new Date();
  if (args.syncedThrough) return isoDay(args.syncedThrough, -7);
  if (args.csvThrough) return isoDay(args.csvThrough, 1);
  return isoDay(now, -365);
}

/** IBANs compare without spaces and case ("DE12 3456" = "de123456"). */
export function sameIban(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const norm = (v: string) => v.replace(/\s+/g, "").toUpperCase();
  return norm(a) === norm(b);
}
