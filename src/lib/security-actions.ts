"use server";

// Einstellungen > Konto > Sicherheit: passkeys and recovery codes. Every
// change asks for the password again, so an open phone or a stolen session
// is not enough to plant a passkey.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";

import { auth } from "@/auth";
import { confirmPassword } from "@/lib/credentials";
import { FAILED, LAST_PASSKEY_WITH_BANK, PASSKEY_FAILED, TOO_MANY_ATTEMPTS, WRONG_PASSWORD } from "@/lib/messages";
import { MAX_PASSKEYS, newPasskeyOptions, passkeyRequest, removePasskey, savePasskey } from "@/lib/passkeys";
import { prisma } from "@/lib/prisma";
import { takeAttempt } from "@/lib/rate-limit";
import { countUnusedCodes, replaceRecoveryCodes } from "@/lib/recovery-codes";

type Failed = { error: string };

/** The signed-in user (guests have no account to protect). */
async function requireAccount() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, name: true, passwordHash: true, isGuest: true },
  });
  if (!user) redirect("/login");
  return user.isGuest ? null : user;
}

type Account = NonNullable<Awaited<ReturnType<typeof requireAccount>>>;

async function requireConfirmed(password: string): Promise<{ user: Account } | Failed> {
  const user = await requireAccount();
  if (!user) return { error: FAILED };
  const confirmed = await confirmPassword(user, String(password));
  if (confirmed === "limited") return { error: TOO_MANY_ATTEMPTS };
  if (confirmed === "wrong") return { error: WRONG_PASSWORD };
  return { user };
}

export async function startNewPasskey(
  password: string,
): Promise<{ options: PublicKeyCredentialCreationOptionsJSON } | Failed> {
  const result = await requireConfirmed(password);
  if (!("user" in result)) return result;
  if ((await prisma.passkey.count({ where: { userId: result.user.id } })) >= MAX_PASSKEYS) {
    return { error: "Du hast schon sehr viele Passkeys. Lösch erst einen alten." };
  }
  return { options: await newPasskeyOptions(result.user) };
}

/** `codes` = fresh recovery codes, when the account had none left; `email` names the account in their file. */
export async function finishNewPasskey(
  answer: unknown,
): Promise<{ codes: string[] | null; email: string } | Failed> {
  // No password here: the one-time challenge only exists after startNewPasskey.
  const user = await requireAccount();
  if (!user) return { error: FAILED };
  if (!(await savePasskey(user.id, answer))) return { error: PASSKEY_FAILED };
  const codes = (await countUnusedCodes(user.id)) === 0 ? await replaceRecoveryCodes(user.id) : null;
  revalidatePath("/dashboard/profil");
  return { codes, email: user.email };
}

export async function deletePasskey(id: string, password: string): Promise<Failed | null> {
  const result = await requireConfirmed(password);
  if (!("user" in result)) return result;
  if ((await removePasskey(result.user.id, String(id))) !== "ok") return { error: LAST_PASSKEY_WITH_BANK };
  revalidatePath("/dashboard/profil");
  return null;
}

export async function createRecoveryCodes(password: string): Promise<{ codes: string[] } | Failed> {
  const result = await requireConfirmed(password);
  if (!("user" in result)) return result;
  const codes = await replaceRecoveryCodes(result.user.id);
  revalidatePath("/dashboard/profil");
  return { codes };
}

/** Passkey instead of the current password, for changing a forgotten one. */
export async function startConfirmation(): Promise<
  { options: PublicKeyCredentialRequestOptionsJSON } | Failed
> {
  const user = await requireAccount();
  if (!user) return { error: FAILED };
  if (!(await takeAttempt("confirmPassword", user.id))) return { error: TOO_MANY_ATTEMPTS };
  return { options: await passkeyRequest(user.id) };
}
