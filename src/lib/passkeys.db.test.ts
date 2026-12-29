// Passkeys, recovery codes and the second factor, tested against a real
// database with real signatures (src/test/authenticator.ts).

import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({ userId: null as string | null, ip: "203.0.113.1", signIn: vi.fn() }));

vi.mock("@/auth", () => ({
  auth: async () => (request.userId ? { user: { id: request.userId } } : null),
  signIn: request.signIn,
  signOut: vi.fn(),
}));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ "x-forwarded-for": request.ip, host: "localhost:3000", "user-agent": "iPhone" }),
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
}));

import { updatePassword } from "@/lib/actions";
import { checkSignIn, checkTicket } from "@/lib/credentials";
import { createToken, takeToken } from "@/lib/one-time-token";
import { checkPasskey, passkeyRequest } from "@/lib/passkeys";
import { prisma } from "@/lib/prisma";
import { createRecoveryCodes, deletePasskey, finishNewPasskey, startNewPasskey } from "@/lib/security-actions";
import { finishPasskeySignIn, resetPasswordWithCode, startPasskeySignIn } from "@/lib/sign-in-actions";
import { TestAuthenticator } from "@/test/authenticator";
import { form, resetDatabase } from "@/test/db";

const SITE = { origin: "http://localhost:3000", rpID: "localhost" };
const PHISHING = { origin: "https://monatsb1ick.example", rpID: "monatsb1ick.example" };
const PASSWORD = "richtig-geheim-und-lang";
const EMAIL = "erika@example.invalid";
const OTHER_EMAIL = "otto@example.invalid";
let userId: string;
let otherId: string;
let device: TestAuthenticator;

const createUser = async (email: string) =>
  (await prisma.user.create({ data: { name: "Test", email, passwordHash: await bcrypt.hash(PASSWORD, 4) } })).id;

/** Sets a passkey up as the settings do; returns the fresh codes. */
async function addPasskey(authenticator = device): Promise<string[]> {
  const start = await startNewPasskey(PASSWORD);
  if ("error" in start) throw new Error(start.error);
  const result = await finishNewPasskey(authenticator.register(start.options.challenge));
  if ("error" in result) throw new Error(result.error);
  return result.codes ?? [];
}

const challenge = async (id: string | null = null) => (await passkeyRequest(id)).challenge;

beforeEach(async () => {
  await resetDatabase();
  request.signIn.mockReset();
  userId = await createUser(EMAIL);
  otherId = await createUser(OTHER_EMAIL);
  request.userId = userId;
  device = new TestAuthenticator(SITE);
});

describe("adding a passkey", () => {
  it("needs the password, not just an open session", async () => {
    expect(await startNewPasskey("falsch")).toEqual({ error: "Das Passwort ist falsch." });
    // Without the challenge from startNewPasskey there is nothing to answer.
    const made = device.register(await challenge());
    expect(await finishNewPasskey(made)).toHaveProperty("error");
    expect(await prisma.passkey.count()).toBe(0);
  });

  it("refuses a challenge made for someone else, twice, or without a fingerprint", async () => {
    request.userId = otherId;
    const foreign = await startNewPasskey(PASSWORD);
    request.userId = userId;
    const start = await startNewPasskey(PASSWORD);
    if ("error" in foreign || "error" in start) throw new Error("setup");

    expect(await finishNewPasskey(device.register(foreign.options.challenge))).toHaveProperty("error");
    const unverified = device.register(start.options.challenge, { userVerified: false });
    expect(await finishNewPasskey(unverified)).toHaveProperty("error");
    // Used up by the attempt above.
    expect(await finishNewPasskey(device.register(start.options.challenge))).toHaveProperty("error");
    expect(await prisma.passkey.count()).toBe(0);
  });

  it("cannot take over a passkey that is on another account", async () => {
    await addPasskey();
    request.userId = otherId;
    await expect(addPasskey()).rejects.toThrow();
    expect(await prisma.passkey.findMany({ select: { userId: true } })).toEqual([{ userId }]);
  });

  it("is not for guests", async () => {
    await prisma.user.update({ where: { id: userId }, data: { isGuest: true } });
    expect(await startNewPasskey(PASSWORD)).toHaveProperty("error");
  });
});

describe("signing in", () => {
  it("stays as it was without a passkey", async () => {
    expect(await checkSignIn(EMAIL, PASSWORD)).toMatchObject({ ok: true });
  });

  it("no longer accepts the password alone, and says so only for the right one", async () => {
    await addPasskey();
    expect(await checkSignIn(EMAIL, PASSWORD)).toEqual({ ok: false, reason: "secondFactor" });
    expect(await checkSignIn(EMAIL, "falsch")).toEqual({ ok: false, reason: "wrong" });
    expect(await checkSignIn(OTHER_EMAIL, PASSWORD)).toMatchObject({ ok: true });
  });

  it("accepts the passkey and opens a session for its account", async () => {
    await addPasskey();
    request.userId = null;
    const start = await startPasskeySignIn();
    if ("error" in start) throw new Error(start.error);
    expect(start.options.allowCredentials).toEqual([]);

    await finishPasskeySignIn(device.signIn(start.options.challenge), "https://evil.example");
    const [provider, { ticket, redirectTo }] = request.signIn.mock.calls[0];
    expect([provider, redirectTo]).toEqual(["ticket", "/dashboard"]);
    expect(await checkTicket(ticket)).toMatchObject({ id: userId });
    expect(await checkTicket(ticket)).toBeNull();
  });

  it("refuses replays, phishing sites, foreign signatures and no fingerprint", async () => {
    await addPasskey();
    const answer = device.signIn(await challenge());
    expect(await checkPasskey(answer, null)).toEqual({ ok: true, userId });
    expect(await checkPasskey(answer, null)).toMatchObject({ ok: false });

    const invalid = { ok: false, reason: "invalid" };
    expect(await checkPasskey(device.signIn(await challenge(), { site: PHISHING }), null)).toEqual(invalid);
    expect(await checkPasskey(device.signIn(await challenge(), { userVerified: false }), null)).toEqual(invalid);

    const stranger = new TestAuthenticator(SITE);
    const forged = { ...stranger.signIn(await challenge()), id: device.id.toString("base64url") };
    expect(await checkPasskey(forged, null)).toEqual(invalid);
    expect(await checkPasskey(stranger.signIn(await challenge()), null)).toEqual({ ok: false, reason: "unknown" });
    expect(await checkPasskey(device.signIn("ausgedacht"), null)).toEqual(invalid);
    expect(await checkPasskey(null, null)).toEqual(invalid);
  });

  it("accepts only the real address in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    try {
      const real = new TestAuthenticator({
        origin: "https://monatsblick.vercel.app",
        rpID: "monatsblick.vercel.app",
      });
      await addPasskey(real);
      expect(await checkPasskey(real.signIn(await challenge()), null)).toEqual({ ok: true, userId });
      expect(await checkPasskey(real.signIn(await challenge(), { site: SITE }), null)).toMatchObject({ ok: false });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("refuses an expired challenge", async () => {
    await addPasskey();
    const answer = device.signIn(await challenge());
    await prisma.oneTimeToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await checkPasskey(answer, null)).toMatchObject({ ok: false });
  });

  it("does not take a challenge or a ticket for the other", async () => {
    const ticket = await createToken("signIn", userId);
    expect(await checkTicket(ticket)).toBeNull();
    expect(await takeToken("confirm", ticket)).toBeNull();
  });

  it("goes back to the password once the last passkey is deleted", async () => {
    await addPasskey();
    const { id } = await prisma.passkey.findFirstOrThrow();
    expect(await deletePasskey(id, "falsch")).toHaveProperty("error");
    request.userId = otherId;
    await deletePasskey(id, PASSWORD);
    expect(await prisma.passkey.count()).toBe(1);

    request.userId = userId;
    expect(await deletePasskey(id, PASSWORD)).toBeNull();
    expect(await checkSignIn(EMAIL, PASSWORD)).toMatchObject({ ok: true });
  });

  it("keeps the last one while a bank is connected", async () => {
    await addPasskey();
    const first = await prisma.passkey.findFirstOrThrow();
    const second = await prisma.passkey.create({
      data: { userId, credentialId: "second", publicKey: Buffer.from("x"), name: "Laptop" },
    });
    const household = await prisma.household.create({
      data: { name: "Test", memberships: { create: { userId, role: "OWNER" } } },
    });
    await prisma.bankConnection.create({
      data: { householdId: household.id, userId, aspspName: "DKB", aspspCountry: "DE", sessionIdSealed: "x", validUntil: new Date() },
    });

    // Two devices at once: one of them stays.
    const results = await Promise.all([deletePasskey(first.id, PASSWORD), deletePasskey(second.id, PASSWORD)]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(await prisma.passkey.count({ where: { userId } })).toBe(1);

    await prisma.bankConnection.deleteMany();
    const last = await prisma.passkey.findFirstOrThrow();
    expect(await deletePasskey(last.id, PASSWORD)).toBeNull();
  });
});

describe("recovery codes", () => {
  it("come with the first passkey and are stored only as hashes", async () => {
    const codes = await addPasskey();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    const stored = JSON.stringify(await prisma.recoveryCode.findMany());
    for (const code of codes) expect(stored).not.toContain(code.replaceAll("-", ""));
    // A second device keeps the codes from before.
    expect(await addPasskey(new TestAuthenticator(SITE))).toEqual([]);
  });

  it("work once next to the password, also when used at the same moment", async () => {
    const [code, second] = await addPasskey();
    expect(await checkSignIn(EMAIL, PASSWORD, "AAAA-AAAA-AAAA")).toEqual({ ok: false, reason: "wrongCode" });
    expect(await checkSignIn(EMAIL, "falsch", code)).toEqual({ ok: false, reason: "wrong" });
    expect(await checkSignIn(EMAIL, PASSWORD, code.toLowerCase())).toMatchObject({ ok: true });
    expect(await checkSignIn(EMAIL, PASSWORD, code)).toEqual({ ok: false, reason: "wrongCode" });

    const both = await Promise.all([1, 2].map(() => checkSignIn(EMAIL, PASSWORD, second)));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });

  it("limits guessing", async () => {
    await addPasskey();
    for (let i = 0; i < 10; i++) await checkSignIn(EMAIL, PASSWORD, "AAAA-AAAA-AAAA");
    expect(await checkSignIn(EMAIL, PASSWORD, "AAAA-AAAA-AAAA")).toEqual({ ok: false, reason: "limited" });
  });

  it("are replaced by new ones", async () => {
    const [old] = await addPasskey();
    expect(await createRecoveryCodes("falsch")).toHaveProperty("error");
    const fresh = await createRecoveryCodes(PASSWORD);
    if ("error" in fresh) throw new Error(fresh.error);
    expect(await checkSignIn(EMAIL, PASSWORD, old)).toMatchObject({ ok: false });
    expect(await checkSignIn(EMAIL, PASSWORD, fresh.codes[0])).toMatchObject({ ok: true });
  });
});

describe("forgotten password", () => {
  const NEW = "ein-ganz-neues-passwort";
  const reset = (values: Record<string, string>) =>
    resetPasswordWithCode({}, form({ email: EMAIL, password: NEW, ...values }));

  it("sets a new one with a code and ends every session", async () => {
    const [code] = await addPasskey();
    await reset({ code });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.sessionVersion).toBe(1);
    expect(await bcrypt.compare(NEW, user.passwordHash)).toBe(true);
    expect(await checkTicket(request.signIn.mock.calls[0][1].ticket)).toMatchObject({ id: userId });

    request.signIn.mockReset();
    expect(await reset({ code, password: "noch-ein-anderes-passwort" })).toHaveProperty("error");
    expect(request.signIn).not.toHaveBeenCalled();
  });

  it("gives the same answer for a wrong code, a foreign code and an unknown address", async () => {
    const [code] = await addPasskey();
    const answer = { error: "E-Mail oder Code stimmt nicht." };
    expect(await reset({ code: "AAAA-AAAA-AAAA" })).toEqual(answer);
    expect(await reset({ code, email: OTHER_EMAIL })).toEqual(answer);
    expect(await reset({ code, email: "niemand@example.invalid" })).toEqual(answer);
    expect(await prisma.user.count({ where: { sessionVersion: { gt: 0 } } })).toBe(0);
  });

  it("does not use the code up when the new password is too short", async () => {
    const [code] = await addPasskey();
    expect(await reset({ code, password: "kurz" })).toHaveProperty("error");
    expect(await prisma.recoveryCode.count({ where: { usedAt: null } })).toBe(8);
  });

  it("can be changed with a passkey of this account only", async () => {
    await addPasskey();
    const change = (passkey: unknown) =>
      updatePassword({}, form({ next: NEW, confirm: NEW, passkey: JSON.stringify(passkey) }));

    request.userId = otherId;
    expect(await change(device.signIn(await challenge(otherId)))).toHaveProperty("error");
    // A sign-in challenge does not count as a confirmation.
    request.userId = userId;
    expect(await change(device.signIn(await challenge()))).toHaveProperty("error");
    expect(await prisma.user.count({ where: { sessionVersion: { gt: 0 } } })).toBe(0);

    await change(device.signIn(await challenge(userId)));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).sessionVersion).toBe(1);
  });
});
