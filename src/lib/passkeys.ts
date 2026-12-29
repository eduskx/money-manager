// Passkeys (WebAuthn): creating them and checking a sign-in. Server only.
//
// A passkey only answers the site it was made for, so a phishing copy of the
// login page gets nothing. "User verification" (fingerprint, face or device
// PIN) is required everywhere: device + that check are the two factors.

import { headers } from "next/headers";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";

import { createToken, takeToken } from "@/lib/one-time-token";
import { passkeyName } from "@/lib/passkey-names";
import { prisma } from "@/lib/prisma";

const PRODUCTION_ORIGIN = "https://monatsblick.vercel.app";

/** Against filling the table; nobody has this many devices. */
export const MAX_PASSKEYS = 20;

/** Bank data is only for accounts that a password alone can't open. */
export async function hasPasskey(userId: string): Promise<boolean> {
  return (await prisma.passkey.findFirst({ where: { userId }, select: { id: true } })) !== null;
}

/**
 * Deletes one of the user's passkeys, but never the last one while a bank is
 * connected. The lock keeps two devices from deleting "not the last" at once.
 */
export async function removePasskey(userId: string, id: string): Promise<"ok" | "bank-connected"> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const [others, banks] = [
      await tx.passkey.count({ where: { userId, id: { not: id } } }),
      await tx.bankConnection.count({ where: { userId } }),
    ];
    if (others === 0 && banks > 0) return "bank-connected";
    await tx.passkey.deleteMany({ where: { id, userId } });
    return "ok";
  });
}

/**
 * The site passkeys belong to. Fixed in production: passkeys made for another
 * address would be lost. Previews and localhost use their own address.
 */
async function site(): Promise<{ origin: string; rpID: string }> {
  if (process.env.VERCEL_ENV === "production") {
    return { origin: PRODUCTION_ORIGIN, rpID: new URL(PRODUCTION_ORIGIN).hostname };
  }
  const host = (await headers()).get("host") ?? "localhost:3000";
  const rpID = host.split(":")[0];
  return { origin: `${rpID === "localhost" ? "http" : "https"}://${host}`, rpID };
}

// The library checks the content; this only makes sure the shape is right
// and nothing huge gets through.
const base64url = z.string().max(20_000).regex(/^[A-Za-z0-9_-]*$/);
const credentialSchema = z.object({
  id: base64url.min(1).max(2000),
  rawId: base64url.min(1).max(2000),
  type: z.literal("public-key"),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).nullish().catch(null),
});
const signInSchema = credentialSchema.extend({
  response: z.object({
    clientDataJSON: base64url,
    authenticatorData: base64url,
    signature: base64url,
    userHandle: base64url.nullish(),
  }),
});
const registrationSchema = credentialSchema.extend({
  response: z.object({
    clientDataJSON: base64url,
    attestationObject: base64url,
    transports: z.array(z.string().max(30)).max(10).nullish(),
  }),
});

/** The challenge inside a browser answer, which names our one-time token. */
function challengeOf(clientDataJSON: string): string {
  try {
    const data: unknown = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8"));
    const challenge = (data as { challenge?: unknown } | null)?.challenge;
    return typeof challenge === "string" ? challenge : "";
  } catch {
    return "";
  }
}

/** `userId` null = whoever has a passkey (sign in), else only this account's. */
export async function passkeyRequest(
  userId: string | null,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const { rpID } = await site();
  const challenge = await createToken(userId ? "confirm" : "signIn", userId);
  const own = userId
    ? await prisma.passkey.findMany({ where: { userId }, select: { credentialId: true, transports: true } })
    : [];
  return generateAuthenticationOptions({
    rpID,
    challenge: Buffer.from(challenge, "base64url"),
    userVerification: "required",
    // Not filled in for a sign-in: it would tell who has an account.
    allowCredentials: own.map((p) => ({ id: p.credentialId, transports: p.transports })),
  });
}

export type PasskeyCheck = { ok: true; userId: string } | { ok: false; reason: "unknown" | "invalid" };

/** Checks the browser's answer to `passkeyRequest`. */
export async function checkPasskey(input: unknown, userId: string | null): Promise<PasskeyCheck> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const answer = parsed.data;

  const challenge = challengeOf(answer.response.clientDataJSON);
  const token = await takeToken(userId ? "confirm" : "signIn", challenge);
  if (!token || token.userId !== userId) return { ok: false, reason: "invalid" };

  const passkey = await prisma.passkey.findUnique({ where: { credentialId: answer.id } });
  if (!passkey || (userId && passkey.userId !== userId)) return { ok: false, reason: "unknown" };

  const { origin, rpID } = await site();
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: { ...answer, clientExtensionResults: {} } as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: Number(passkey.counter),
      },
    });
    if (!verified) return { ok: false, reason: "invalid" };
    // Gone in the meantime (deleted on another device) = no sign-in.
    const { count } = await prisma.passkey.updateMany({
      where: { id: passkey.id },
      data: { counter: authenticationInfo.newCounter, lastUsedAt: new Date() },
    });
    return count === 1 ? { ok: true, userId: passkey.userId } : { ok: false, reason: "unknown" };
  } catch {
    // The library throws for a wrong origin, signature or counter.
    return { ok: false, reason: "invalid" };
  }
}

export async function newPasskeyOptions(user: {
  id: string;
  email: string;
  name: string | null;
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const { rpID } = await site();
  const challenge = await createToken("addPasskey", user.id);
  const existing = await prisma.passkey.findMany({
    where: { userId: user.id },
    select: { credentialId: true, transports: true },
  });
  return generateRegistrationOptions({
    rpName: "Monatsblick",
    rpID,
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    userDisplayName: user.name ?? user.email,
    challenge: Buffer.from(challenge, "base64url"),
    attestationType: "none",
    // One passkey per device: the browser refuses a second one.
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    // Has to be findable without typing the e-mail first.
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
}

/** Stores the new passkey. False = the browser's answer did not check out. */
export async function savePasskey(userId: string, input: unknown): Promise<boolean> {
  const parsed = registrationSchema.safeParse(input);
  if (!parsed.success) return false;
  const answer = parsed.data;

  const challenge = challengeOf(answer.response.clientDataJSON);
  const token = await takeToken("addPasskey", challenge);
  if (!token || token.userId !== userId) return false;

  const { origin, rpID } = await site();
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: { ...answer, clientExtensionResults: {} } as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch {
    return false;
  }
  if (!verification.verified) return false;

  const { credential } = verification.registrationInfo;
  const names = await prisma.passkey.findMany({ where: { userId }, select: { name: true } });
  if (names.length >= MAX_PASSKEYS) return false;
  const userAgent = (await headers()).get("user-agent") ?? "";
  const { count } = await prisma.passkey.createMany({
    data: {
      userId,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey),
      counter: credential.counter,
      transports: answer.response.transports ?? [],
      name: passkeyName(
        userAgent,
        answer.authenticatorAttachment !== "cross-platform",
        names.map((p) => p.name),
      ),
    },
    // The same credential twice (also on another account) is refused.
    skipDuplicates: true,
  });
  return count === 1;
}
