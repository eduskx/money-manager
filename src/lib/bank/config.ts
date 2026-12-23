// Bank sync configuration, read from the environment. Server only.
//
// Enable Banking's free "restricted production" mode is for the personal
// use of a private person, with their OWN accounts only. So every person
// brings their own Enable Banking app (BankCredential), and the feature is
// off unless the deployment has an encryption key for those credentials.
// Even then only allowlisted e-mail addresses may use it: the app should
// not hold bank keys of strangers who happen to register.
//
// Env vars (Vercel, target Production only; never in the repo):
//   BANK_ENCRYPTION_KEY         32 random bytes, base64 (`openssl rand -base64 32`)
//   BANK_SYNC_EMAILS            Comma-separated e-mails allowed to use bank sync
//   ENABLE_BANKING_REDIRECT_URL Optional, defaults to the production callback

import { normalizeEmail } from "@/lib/email";

export const DEFAULT_REDIRECT_URL = "https://monatsblick.vercel.app/api/bank/callback";

export type BankConfig = {
  encryptionKey: Buffer;
  redirectUrl: string;
  allowedEmails: ReadonlySet<string>;
};

export function parseEmailList(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map(normalizeEmail)
      .filter(Boolean),
  );
}

/** The key must be exactly 32 bytes; anything else is a setup mistake. */
export function parseEncryptionKey(value: string | undefined): Buffer | null {
  if (!value) return null;
  const key = Buffer.from(value.trim(), "base64");
  return key.length === 32 ? key : null;
}

/** The config, or null when bank sync is not set up on this deployment. */
export function bankConfig(env: Record<string, string | undefined> = process.env): BankConfig | null {
  const encryptionKey = parseEncryptionKey(env.BANK_ENCRYPTION_KEY);
  if (!encryptionKey) return null;
  return {
    encryptionKey,
    redirectUrl: env.ENABLE_BANKING_REDIRECT_URL?.trim() || DEFAULT_REDIRECT_URL,
    allowedEmails: parseEmailList(env.BANK_SYNC_EMAILS),
  };
}

/** May this user use bank sync on this deployment? */
export function bankSyncAllowed(
  user: { email: string; isGuest: boolean },
  config: BankConfig | null,
): boolean {
  if (!config || user.isGuest) return false;
  return config.allowedEmails.has(normalizeEmail(user.email));
}
