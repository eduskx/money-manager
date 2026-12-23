"use server";

// Signing in: password, passkey, recovery code. All of this is reachable
// without a session, so everything counts against a limit first.

import { AuthError } from "next-auth";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { z } from "zod";

import { signIn } from "@/auth";
import { resetPassword } from "@/lib/credentials";
import { safeNextPath } from "@/lib/invite-path";
import {
  CHECK_INPUT,
  PASSKEY_FAILED,
  SECOND_FACTOR_CODE,
  TOO_MANY_ATTEMPTS,
  TOO_MANY_ATTEMPTS_CODE,
  WRONG_CODE_CODE,
} from "@/lib/messages";
import { openSession } from "@/lib/open-session";
import { checkPasskey, passkeyRequest } from "@/lib/passkeys";
import { newPasswordSchema } from "@/lib/password-rules";
import { currentVisitor, takeAttempt } from "@/lib/rate-limit";

export type SignInState = {
  error?: string;
  /** The password is right, now the passkey or a recovery code is needed. */
  secondFactor?: boolean;
};

export async function authenticate(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const code = String(formData.get("code") ?? "").trim();
  try {
    await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      ...(code && { code }),
      redirectTo: safeNextPath(formData.get("next")),
    });
  } catch (error) {
    // Auth.js reports a successful redirect as an exception too: pass it on.
    if (!(error instanceof AuthError)) throw error;
    const reason = "code" in error ? error.code : null;
    if (reason === TOO_MANY_ATTEMPTS_CODE) return { error: TOO_MANY_ATTEMPTS };
    if (reason === SECOND_FACTOR_CODE) return { secondFactor: true };
    if (reason === WRONG_CODE_CODE) {
      return { secondFactor: true, error: "Dieser Code stimmt nicht oder ist schon verbraucht." };
    }
    return { error: "E-Mail oder Passwort ist falsch." };
  }
  return {};
}

export async function startPasskeySignIn(): Promise<
  { options: PublicKeyCredentialRequestOptionsJSON } | { error: string }
> {
  if (!(await takeAttempt("passkeyIp", await currentVisitor()))) return { error: TOO_MANY_ATTEMPTS };
  return { options: await passkeyRequest(null) };
}

/** Redirects when it worked. `unknown` = the account no longer has this passkey. */
export async function finishPasskeySignIn(
  answer: unknown,
  next: string | null,
): Promise<{ error: string; unknown?: boolean }> {
  if (!(await takeAttempt("passkeyIp", await currentVisitor()))) return { error: TOO_MANY_ATTEMPTS };
  const result = await checkPasskey(answer, null);
  if (!result.ok) {
    return result.reason === "unknown"
      ? { error: "Diesen Passkey gibt es in Monatsblick nicht mehr. Nimm dein Passwort.", unknown: true }
      : { error: PASSKEY_FAILED };
  }
  await openSession(result.userId, safeNextPath(next));
  return { error: PASSKEY_FAILED }; // not reached: openSession redirects
}

const ResetSchema = z.object({
  email: z.string().trim().min(1, "Bitte gib deine E-Mail-Adresse ein.").max(320),
  code: z.string().trim().min(1, "Bitte gib einen Code ein.").max(100),
  password: newPasswordSchema,
});

export async function resetPasswordWithCode(
  _prev: { error?: string },
  formData: FormData,
): Promise<{ error?: string }> {
  const parsed = ResetSchema.safeParse({
    email: formData.get("email"),
    code: formData.get("code"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? CHECK_INPUT };

  const { email, code, password } = parsed.data;
  const result = await resetPassword(email, code, password);
  if (!result.ok) {
    return {
      error: result.reason === "limited" ? TOO_MANY_ATTEMPTS : "E-Mail oder Code stimmt nicht.",
    };
  }
  await openSession(result.userId, "/dashboard");
  return {}; // not reached: openSession redirects
}
