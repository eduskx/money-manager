// Checking passwords, the only place that does it. Server only.

import bcrypt from "bcryptjs";

import { normalizeEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import {
  clearAttempts,
  currentVisitor,
  deleteExpiredLimits,
  returnAttempt,
  takeAttempt,
} from "@/lib/rate-limit";

export const PASSWORD_ROUNDS = 10;

// Compared against when the address is unknown, so that the answer takes as
// long as for a known one and does not reveal who has an account.
// (The hash of a random value nobody kept, with PASSWORD_ROUNDS rounds.)
const NOBODY_HASH = "$2b$10$vPUWgAbUWBrKN3Vp29sUzubjHZxnbHtAsOX7z8VDn/92w4PKsUGba";

export type SignInUser = { id: string; email: string; name: string | null; sessionVersion: number };
export type SignInResult = { ok: true; user: SignInUser } | { ok: false; reason: "wrong" | "limited" };

/** E-mail + password at sign-in, limited per visitor and per account. */
export async function checkSignIn(rawEmail: string, password: string): Promise<SignInResult> {
  const email = normalizeEmail(rawEmail);
  const visitor = await currentVisitor();
  const pair = `${visitor} ${email}`;

  // One after the other: an attempt the narrow limits refuse must not use
  // up the account's own one, or a single visitor could lock the owner out.
  if (!(await takeAttempt("loginIp", visitor))) return { ok: false, reason: "limited" };
  if (!(await takeAttempt("loginPair", pair))) return { ok: false, reason: "limited" };
  if (!(await takeAttempt("loginEmail", email))) return { ok: false, reason: "limited" };

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, sessionVersion: true, passwordHash: true },
  });
  const matches = await bcrypt.compare(password, user?.passwordHash ?? NOBODY_HASH);
  if (!user || !matches) return { ok: false, reason: "wrong" };

  // loginIp only gets this one attempt back: with a full reset, a visitor
  // could sign in to an account of their own to keep guessing at others.
  await Promise.all([
    returnAttempt("loginIp", visitor),
    clearAttempts("loginPair", pair),
    clearAttempts("loginEmail", email),
  ]);
  await deleteExpiredLimits();
  const { id, name, sessionVersion } = user;
  return { ok: true, user: { id, email: user.email, name, sessionVersion } };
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
