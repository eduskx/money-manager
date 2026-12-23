// One-time codes for a forgotten password or a lost device. Server only.

import { randomInt, scrypt } from "node:crypto";
import { promisify } from "node:util";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { normalizeCode, RECOVERY_CODE_COUNT } from "@/lib/recovery-code-format";

// No 0/O, 1/I/L, U: easy to read from paper. 12 of 30 = 58 random bits.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const GROUPS = 3;
const GROUP_LENGTH = 4;

const derive = promisify(scrypt) as (secret: string, salt: string, length: number) => Promise<Buffer>;

/** Slow on purpose. The user id as salt lets one hash check all codes. */
async function hashCode(userId: string, code: string): Promise<string> {
  return (await derive(normalizeCode(code), userId, 32)).toString("base64url");
}

function randomCode(): string {
  return Array.from({ length: GROUPS }, () =>
    Array.from({ length: GROUP_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""),
  ).join("-");
}

/** Makes new codes; the ones from before stop working. */
export async function replaceRecoveryCodes(userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, randomCode);
  const hashes = await Promise.all(codes.map((code) => hashCode(userId, code)));
  await prisma.$transaction([
    prisma.recoveryCode.deleteMany({ where: { userId } }),
    prisma.recoveryCode.createMany({ data: hashes.map((hash) => ({ userId, hash })) }),
  ]);
  return codes;
}

/**
 * Uses a code up. False = wrong or already used. Without a user the same work
 * is done for nothing, so the time does not tell whether an account exists.
 */
export async function consumeRecoveryCode(
  userId: string | null,
  code: string,
  db: Prisma.TransactionClient = prisma,
): Promise<boolean> {
  const hash = await hashCode(userId ?? "nobody", code);
  const { count } = await db.recoveryCode.updateMany({
    where: { userId: userId ?? "", hash, usedAt: null },
    data: { usedAt: new Date() },
  });
  return count === 1;
}

export function countUnusedCodes(userId: string): Promise<number> {
  return prisma.recoveryCode.count({ where: { userId, usedAt: null } });
}
