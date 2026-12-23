// Invite links and paths that login and register may lead to. Client-safe (no
// node:crypto).

/** How long an invite link stays valid. */
export const INVITE_TTL_DAYS = 7;

/** The token in a `next` path that leads to an invite, else null. */
export function inviteTokenFromPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.match(/^\/einladung\/([A-Za-z0-9_-]{43})$/)?.[1] ?? null;
}

/**
 * Where login and register may send the user afterwards. Only our own invite
 * and dashboard paths: anything else ("//evil.example", "https://…") would
 * turn the login form into an open redirect.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/dashboard";
  if (inviteTokenFromPath(value)) return value;
  if (/^\/dashboard(\/[A-Za-z0-9_/-]*)?$/.test(value)) return value;
  return "/dashboard";
}
