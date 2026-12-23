import { z } from "zod";

/** NIST SP 800-63B-4 asks for 15 where a password can be the only factor. */
export const MIN_PASSWORD_LENGTH = 15;
export const PASSWORD_HINT = `Mindestens ${MIN_PASSWORD_LENGTH} Zeichen, zum Beispiel vier zufällige Wörter.`;
/** bcrypt silently ignores everything after 72 bytes. */
const MAX_PASSWORD_BYTES = 72;

/** A password someone picks now. Older, shorter ones keep working. */
export const newPasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben.`)
  .refine((p) => new TextEncoder().encode(p).length <= MAX_PASSWORD_BYTES, {
    message: "Das Passwort ist zu lang. Nimm höchstens 72 Zeichen.",
  });
