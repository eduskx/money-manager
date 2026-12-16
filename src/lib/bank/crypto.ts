// Encryption for bank credentials at rest. Server only (Node crypto).
//
// A member's Enable Banking private key, and the session ids and account
// uids it unlocks, read someone's bank account. They live in the database,
// sealed with AES-256-GCM; the key (BANK_ENCRYPTION_KEY) lives only in the
// environment. A leaked database alone reads nothing.
//
// Each sealed value is bound to what it belongs to (`context`, e.g. the
// user id): a value copied into another row fails to open.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** `v1.<iv>.<ciphertext+tag>`, base64url. */
export function seal(plaintext: string, key: Buffer, context: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return [VERSION, iv.toString("base64url"), body.toString("base64url")].join(".");
}

/** Throws if the value was changed, moved to another context, or sealed with another key. */
export function unseal(sealed: string, key: Buffer, context: string): string {
  const [version, ivPart, bodyPart] = sealed.split(".");
  if (version !== VERSION || !ivPart || !bodyPart) throw new Error("Unknown sealed format");
  const body = Buffer.from(bodyPart, "base64url");
  if (body.length <= TAG_BYTES) throw new Error("Sealed value too short");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"));
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(body.subarray(body.length - TAG_BYTES));
  return Buffer.concat([
    decipher.update(body.subarray(0, body.length - TAG_BYTES)),
    decipher.final(),
  ]).toString("utf8");
}
