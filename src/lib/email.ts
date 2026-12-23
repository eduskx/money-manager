import { z } from "zod";

/**
 * One spelling per address. Postgres compares text case-sensitively, so
 * without this "Erika@…" and "erika@…" would be two accounts.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Validates an address from a form and returns its normalized spelling. */
export const emailSchema = z
  .string()
  .transform(normalizeEmail)
  .pipe(z.email("Bitte gib eine gültige E-Mail-Adresse an."));
