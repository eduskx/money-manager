// Limits for everything an anonymous visitor can repeat: guessing passwords,
// creating accounts, starting guest sessions. Server only.
//
// The counters live in Postgres, not in memory: on Vercel every function
// instance has its own memory, so a memory counter would not add up.
//
// Every attempt is counted BEFORE the work happens, in one atomic statement.
// Counting afterwards would let many parallel requests slip through.

import { createHmac } from "node:crypto";

import { headers } from "next/headers";

import { prisma } from "@/lib/prisma";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Limit = { max: number; seconds: number };

export const LIMITS = {
  /** One visitor guessing at one account. */
  loginPair: { max: 10, seconds: 15 * MINUTE },
  /** One visitor trying many accounts. */
  loginIp: { max: 50, seconds: 15 * MINUTE },
  /** Many visitors guessing at one account. High, so that nobody can lock
   *  the owner out from a single connection (loginPair stops them first). */
  loginEmail: { max: 100, seconds: HOUR },
  /** Asking for a passkey sign-in and answering it. */
  passkeyIp: { max: 100, seconds: 15 * MINUTE },
  /** Password prompts while signed in (e-mail, password, delete account). */
  confirmPassword: { max: 10, seconds: 15 * MINUTE },
  /** Moving the account to another address (also tells if one is taken). */
  changeEmail: { max: 10, seconds: HOUR },
  registerIp: { max: 10, seconds: HOUR },
  registerAll: { max: 200, seconds: DAY },
  guestIp: { max: 10, seconds: HOUR },
  guestAll: { max: 300, seconds: DAY },
} satisfies Record<string, Limit>;

export type LimitName = keyof typeof LIMITS;

/** An HMAC, so the table holds neither IP nor e-mail addresses. */
function storageKey(name: LimitName, subject: string): string {
  const secret = process.env.AUTH_SECRET ?? "";
  return `${name}:${createHmac("sha256", secret).update(subject).digest("base64url")}`;
}

/** Counts one attempt. False = over the limit, do not go on. */
export async function takeAttempt(name: LimitName, subject = ""): Promise<boolean> {
  const { max, seconds } = LIMITS[name];
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" AS r ("key", "count", "resetAt")
    VALUES (${storageKey(name, subject)}, 1, (now() AT TIME ZONE 'utc') + ${seconds} * interval '1 second')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN r."resetAt" <= (now() AT TIME ZONE 'utc') THEN 1 ELSE r."count" + 1 END,
      "resetAt" = CASE WHEN r."resetAt" <= (now() AT TIME ZONE 'utc') THEN excluded."resetAt" ELSE r."resetAt" END
    RETURNING "count"`;
  return (rows[0]?.count ?? max + 1) <= max;
}

/** Takes a counted attempt back: it was the right password after all. */
export async function returnAttempt(name: LimitName, subject = ""): Promise<void> {
  await prisma.rateLimit.updateMany({
    where: { key: storageKey(name, subject), count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
}

/** Starts a counter over. */
export async function clearAttempts(name: LimitName, subject = ""): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key: storageKey(name, subject) } });
}

export async function deleteExpiredLimits(): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
}

/**
 * Who counts as one visitor. An IPv6 connection owns a whole /64 network, so
 * only that part counts; otherwise every request could use a fresh address.
 */
export function visitorOf(ip: string): string {
  const address = ip.trim().toLowerCase();
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];
  if (!address.includes(":")) return address;
  const [head, tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(zeros).fill("0"), ...right];
  return groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":");
}

/** The visitor behind this request. Vercel sets the header itself and
 *  overwrites whatever the client sends, so it can't be forged there. */
export async function currentVisitor(): Promise<string> {
  const h = await headers();
  return visitorOf(h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "unknown");
}
