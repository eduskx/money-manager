import { signIn } from "@/auth";
import { createToken } from "@/lib/one-time-token";

/**
 * Signs a user in who has just proven who they are (passkey, recovery code,
 * password change) and redirects. Server only: never call it before that
 * proof, there is no further check.
 */
export async function openSession(userId: string, redirectTo: string): Promise<void> {
  await signIn("ticket", { ticket: await createToken("session", userId), redirectTo });
}
