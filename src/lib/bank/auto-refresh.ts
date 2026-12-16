// When the app fetches new bank transactions on its own. Client-safe: no
// Prisma, no Node APIs.
//
// Rules (decided with Edu, 2026-12-16):
// - Every cold start of the app syncs: a fresh page load, a reopened PWA
//   whose process was killed.
// - Coming back from the background syncs only after the app was hidden
//   for at least RETURN_REFRESH_AFTER_MS.
// - Never while the app is hidden. Every fetch happens with the member in
//   front of the app, so it carries PSU headers and does not count against
//   the bank's limit of ~4 unattended fetches per account and day (PSD2 RTS
//   Art. 36). Enable Banking's terms forbid automated background access.

/** Hidden at least this long → refresh on return. */
export const RETURN_REFRESH_AFTER_MS = 15 * 60 * 1000;

/**
 * Should the app sync when it becomes visible again? `hiddenSince` is when
 * it went to the background, null if it never did since the last sync.
 */
export function shouldRefreshOnReturn(
  hiddenSince: number | null,
  now: number,
  thresholdMs: number = RETURN_REFRESH_AFTER_MS,
): boolean {
  if (hiddenSince === null) return false;
  return now - hiddenSince >= thresholdMs;
}

/** Toast text for an automatic sync, or null when there is nothing to say. */
export function autoSyncMessage(summary: { added: number } | null): string | null {
  if (!summary || summary.added <= 0) return null;
  return summary.added === 1 ? "1 neuer Umsatz" : `${summary.added} neue Umsätze`;
}
