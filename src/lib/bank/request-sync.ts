// Client side of /api/bank/sync. Client-safe: types only from the server.

import type { SyncSummary } from "./sync";

/**
 * Asks the server to fetch new bank transactions. `auto` = started by the
 * app, otherwise the member pressed "Jetzt abrufen". Null when bank sync is
 * off for this member. Throws when offline.
 *
 * A plain fetch on purpose, not a server action: Next runs a page's server
 * actions one after the other, so every other tap (switching the household,
 * saving an entry) would wait until the bank has answered. The caller
 * refreshes the page when `connections` > 0.
 */
export async function requestBankSync(auto: boolean): Promise<SyncSummary | null> {
  const response = await fetch("/api/bank/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auto }),
  });
  if (response.status === 403) return null;
  if (!response.ok) throw new Error(`Bank sync answered ${response.status}`);
  return (await response.json()) as SyncSummary;
}
