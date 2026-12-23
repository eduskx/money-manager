// Values that count once, within minutes: passkey challenges and session
// tickets. Server only. The database holds a hash, never the value.

import { createHash, randomBytes } from "node:crypto";

import { prisma } from "@/lib/prisma";

const SECONDS = {
  /** Passkey challenges: sign in, add a passkey, confirm who is there. */
  signIn: 5 * 60,
  addPasskey: 5 * 60,
  confirm: 5 * 60,
  /** Opens a session. Used by the server itself, right after it is made. */
  session: 60,
} as const;

export type TokenPurpose = keyof typeof SECONDS;

const hashOf = (value: string) => createHash("sha256").update(value).digest("base64url");

export async function createToken(purpose: TokenPurpose, userId: string | null): Promise<string> {
  const value = randomBytes(32).toString("base64url");
  await prisma.oneTimeToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.oneTimeToken.create({
    data: {
      hash: hashOf(value),
      purpose,
      userId,
      expiresAt: new Date(Date.now() + SECONDS[purpose] * 1000),
    },
  });
  return value;
}

/** Uses the token up. Null = unknown, expired, used, or for something else. */
export async function takeToken(
  purpose: TokenPurpose,
  value: string,
): Promise<{ userId: string | null } | null> {
  // One DELETE, so two requests with the same token can't both win.
  const rows = await prisma.$queryRaw<{ userId: string | null }[]>`
    DELETE FROM "OneTimeToken"
    WHERE "hash" = ${hashOf(value)} AND "purpose" = ${purpose}
      AND "expiresAt" > (now() AT TIME ZONE 'utc')
    RETURNING "userId"`;
  return rows[0] ?? null;
}
