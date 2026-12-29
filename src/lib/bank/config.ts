// Bank sync configuration, read from the environment. Server only.
//
// Enable Banking's free "restricted production" mode is for the personal
// use of a private person, with their OWN accounts only. So every person
// brings their own Enable Banking app (BankCredential), and the feature is
// off unless the deployment has an encryption key for those credentials.
// With it, everyone with an account of their own may use it (Edu, 2026-12-29,
// replaced an e-mail allowlist): accounts are by invitation only, so no
// stranger's bank keys end up here. Guests stay out.
//
// Env vars (Vercel, target Production only; never in the repo):
//   BANK_ENCRYPTION_KEY         32 random bytes, base64 (`openssl rand -base64 32`)
//   ENABLE_BANKING_REDIRECT_URL Optional, defaults to the production callback

export const DEFAULT_REDIRECT_URL = "https://monatsblick.vercel.app/api/bank/callback";

export type BankConfig = {
  encryptionKey: Buffer;
  redirectUrl: string;
};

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
  };
}

/** May this user use bank sync on this deployment? Everyone but guests. */
export function bankSyncAllowed(user: { isGuest: boolean }, config: BankConfig | null): boolean {
  return config !== null && !user.isGuest;
}
