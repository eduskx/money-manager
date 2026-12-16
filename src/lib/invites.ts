// Invite links: token creation, hashing and the rules for when a link still
// works. No Prisma here, so the rules are unit-testable (invites.test.ts).
//
// The token is 32 random bytes (256 bit), sent once to the inviter and never
// stored. The database keeps only its SHA-256 hash. A plain fast hash is the
// right tool here: bcrypt exists to slow down guessing of low-entropy
// passwords, but nobody can guess 256 random bits, and a deterministic hash
// lets us look the invite up with a unique index.

import { createHash, randomBytes } from "node:crypto";

/** How long an invite link stays valid. */
export const INVITE_TTL_DAYS = 7;
/** Open (unused, unexpired) invites per household, against link spam. */
export const MAX_OPEN_INVITES = 10;
/** Households one user can belong to. */
export const MAX_HOUSEHOLDS = 10;

export function createInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Cheap shape check before touching the database. */
export function isPlausibleToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function inviteExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export type InviteState = "open" | "accepted" | "revoked" | "expired";

export function inviteState(
  invite: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): InviteState {
  if (invite.acceptedAt) return "accepted";
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  return "open";
}

/**
 * Where login and register may send the user afterwards. Only our own invite
 * and dashboard paths: anything else ("//evil.example", "https://…") would
 * turn the login form into an open redirect.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/dashboard";
  if (/^\/einladung\/[A-Za-z0-9_-]{43}$/.test(value)) return value;
  if (/^\/dashboard(\/[A-Za-z0-9_/-]*)?$/.test(value)) return value;
  return "/dashboard";
}
