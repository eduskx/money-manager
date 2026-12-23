// Checking passwords, the only place that does it. Server only.

import bcrypt from "bcryptjs";

import { normalizeEmail } from "@/lib/email";
import { takeToken } from "@/lib/one-time-token";
import { prisma } from "@/lib/prisma";
import {
  clearAttempts,
  currentVisitor,
  deleteExpiredLimits,
  returnAttempt,
  takeAttempt,
} from "@/lib/rate-limit";
import { consumeRecoveryCode } from "@/lib/recovery-codes";

export const PASSWORD_ROUNDS = 10;

// Compared against when the address is unknown, so that the answer takes as
// long as for a known one and does not reveal who has an account.
// (The hash of a random value nobody kept, with PASSWORD_ROUNDS rounds.)
const NOBODY_HASH = "$2b$10$vPUWgAbUWBrKN3Vp29sUzubjHZxnbHtAsOX7z8VDn/92w4PKsUGba";

const SIGN_IN_FIELDS = { id: true, email: true, name: true, sessionVersion: true } as const;

export type SignInUser = { id: string; email: string; name: string | null; sessionVersion: number };
export type SignInResult =
  | { ok: true; user: SignInUser }
  /** secondFactor: the password is right, but this account has a passkey. */
  | { ok: false; reason: "wrong" | "limited" | "secondFactor" | "wrongCode" };

/** The counters one attempt at an account uses, whether password or code. */
async function takeAccountAttempt(email: string) {
  const visitor = await currentVisitor();
  const pair = `${visitor} ${email}`;
  // One after the other: an attempt the narrow limits refuse must not use
  // up the account's own one, or a single visitor could lock the owner out.
  const allowed =
    (await takeAttempt("loginIp", visitor)) &&
    (await takeAttempt("loginPair", pair)) &&
    (await takeAttempt("loginEmail", email));
  return {
    allowed,
    /** Signed in. loginIp only gets this one attempt back: with a full reset,
     *  a visitor could sign in to an account of their own to keep guessing. */
    async succeeded() {
      await Promise.all([
        returnAttempt("loginIp", visitor),
        clearAttempts("loginPair", pair),
        clearAttempts("loginEmail", email),
      ]);
      await deleteExpiredLimits();
    },
    /** Neither a failure nor a sign-in: only takes this attempt back. */
    async undo() {
      await Promise.all([
        returnAttempt("loginIp", visitor),
        returnAttempt("loginPair", pair),
        returnAttempt("loginEmail", email),
      ]);
    },
  };
}

/**
 * E-mail + password at sign-in, limited per visitor and per account. Once the
 * account has a passkey, the password needs a recovery code next to it. This
 * is checked here, not in the form, so no other way in skips it.
 */
export async function checkSignIn(
  rawEmail: string,
  password: string,
  code = "",
): Promise<SignInResult> {
  const email = normalizeEmail(rawEmail);
  const attempt = await takeAccountAttempt(email);
  if (!attempt.allowed) return { ok: false, reason: "limited" };

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      ...SIGN_IN_FIELDS,
      passwordHash: true,
      _count: { select: { passkeys: true } },
    },
  });
  const matches = await bcrypt.compare(password, user?.passwordHash ?? NOBODY_HASH);
  if (!user || !matches) return { ok: false, reason: "wrong" };

  if (user._count.passkeys > 0) {
    if (!code) {
      await attempt.undo();
      return { ok: false, reason: "secondFactor" };
    }
    if (!(await consumeRecoveryCode(user.id, code))) return { ok: false, reason: "wrongCode" };
  }

  await attempt.succeeded();
  const { id, name, sessionVersion } = user;
  return { ok: true, user: { id, email: user.email, name, sessionVersion } };
}

/** Sets a new password with a recovery code. Ends every session. */
export async function resetPassword(
  rawEmail: string,
  code: string,
  newPassword: string,
): Promise<{ ok: true; userId: string } | { ok: false; reason: "wrong" | "limited" }> {
  const email = normalizeEmail(rawEmail);
  const attempt = await takeAccountAttempt(email);
  if (!attempt.allowed) return { ok: false, reason: "limited" };

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  // Before the code is checked, so the answer takes as long either way.
  const passwordHash = await bcrypt.hash(newPassword, PASSWORD_ROUNDS);
  const done = await prisma.$transaction(async (tx) => {
    if (!(await consumeRecoveryCode(user?.id ?? null, code, tx)) || !user) return false;
    await tx.user.update({ where: { id: user.id }, data: passwordChange(passwordHash) });
    return true;
  });
  if (!done || !user) return { ok: false, reason: "wrong" };

  await attempt.succeeded();
  return { ok: true, userId: user.id };
}

/** Raising the version ends every session of the account (session-token.ts). */
export function passwordChange(passwordHash: string) {
  return { passwordHash, passwordChangedAt: new Date(), sessionVersion: { increment: 1 } };
}

/**
 * The user behind a session ticket. Only the server makes tickets, after a
 * passkey or a recovery code checked out, and each works once.
 */
export async function checkTicket(ticket: string): Promise<SignInUser | null> {
  const token = await takeToken("session", ticket);
  if (!token?.userId) return null;
  return prisma.user.findUnique({ where: { id: token.userId }, select: SIGN_IN_FIELDS });
}

/** The password again, for a signed-in user changing something important. */
export async function confirmPassword(
  user: { id: string; passwordHash: string },
  password: string,
): Promise<"ok" | "wrong" | "limited"> {
  if (!(await takeAttempt("confirmPassword", user.id))) return "limited";
  if (!(await bcrypt.compare(password, user.passwordHash))) return "wrong";
  await clearAttempts("confirmPassword", user.id);
  return "ok";
}
