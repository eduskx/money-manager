// Sign-in limits, session revocation and address handling, tested against a
// real database. Only Auth.js and Next's request helpers are replaced.

import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => ({
  userId: null as string | null,
  ip: "203.0.113.1",
  signIn: vi.fn(),
}));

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
  headers: async () => new Headers({ "x-forwarded-for": request.ip }),
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
}));

import { createAccountInvite, revokeAccountInvite } from "@/lib/account-invite-actions";
import { loadAccountInvites } from "@/lib/account-invites";
import { deleteAccount, loginAsGuest, register, updateEmail, updatePassword } from "@/lib/actions";
import { checkSignIn, checkTicket } from "@/lib/credentials";
import { createInviteToken, hashInviteToken, inviteExpiry } from "@/lib/invites";
import { INVITE_NEEDED, TOO_MANY_ATTEMPTS } from "@/lib/messages";
import { prisma } from "@/lib/prisma";
import { LIMITS, takeAttempt } from "@/lib/rate-limit";
import { checkToken } from "@/lib/session-token";
import { form, resetDatabase } from "@/test/db";

const PASSWORD = "richtig-geheim-und-lang";
const EMAIL = "erika@example.invalid";
let userId: string;

const signIn = (password: string, email = EMAIL) => checkSignIn(email, password);
const wrong = { ok: false, reason: "wrong" };
const limited = { ok: false, reason: "limited" };

/** Uses up a counter without the bcrypt work of real attempts. */
async function exhaust(name: keyof typeof LIMITS, subject = "") {
  await takeAttempt(name, subject);
  await prisma.rateLimit.updateMany({
    where: { key: { startsWith: `${name}:` } },
    data: { count: LIMITS[name].max },
  });
}

beforeEach(async () => {
  await resetDatabase();
  request.ip = "203.0.113.1";
  request.signIn.mockReset();
  const user = await prisma.user.create({
    data: { name: "Erika", email: EMAIL, passwordHash: await bcrypt.hash(PASSWORD, 4) },
  });
  userId = user.id;
  request.userId = userId;
});

describe("sign-in limits", () => {
  it("refuses the right password too after ten wrong ones", async () => {
    for (let i = 0; i < 10; i++) expect(await signIn(`falsch-${i}`)).toEqual(wrong);
    expect(await signIn(PASSWORD)).toEqual(limited);
  });

  it("counts parallel attempts one by one", async () => {
    const results = await Promise.all(Array.from({ length: 25 }, (_, i) => signIn(`falsch-${i}`)));
    expect(results.filter((r) => !r.ok && r.reason === "wrong")).toHaveLength(10);
  });

  it("does not lock the owner out on another connection", async () => {
    for (let i = 0; i < 30; i++) await signIn(`falsch-${i}`);
    request.ip = "198.51.100.9";
    expect(await signIn(PASSWORD)).toMatchObject({ ok: true, user: { id: userId } });
  });

  it("stops guessing that is spread over many connections", async () => {
    await exhaust("loginEmail", EMAIL);
    request.ip = "198.51.100.9";
    expect(await signIn("falsch")).toEqual(limited);
  });

  it("stops one visitor who tries many accounts", async () => {
    await exhaust("loginIp", request.ip);
    expect(await signIn("falsch", "jemand@example.invalid")).toEqual(limited);
  });

  it("starts over after a successful sign-in and after the window", async () => {
    for (let i = 0; i < 9; i++) await signIn(`falsch-${i}`);
    expect(await signIn(PASSWORD)).toMatchObject({ ok: true });
    for (let i = 0; i < 10; i++) expect(await signIn(`falsch-${i}`)).toEqual(wrong);
    expect(await signIn(PASSWORD)).toEqual(limited);

    await prisma.rateLimit.updateMany({ data: { resetAt: new Date(Date.now() - 1000) } });
    expect(await signIn(PASSWORD)).toMatchObject({ ok: true });
  });

  it("stores neither the address nor the IP", async () => {
    await signIn("falsch");
    const keys = (await prisma.rateLimit.findMany()).map((r) => r.key).join(" ");
    expect(keys).not.toContain("erika");
    expect(keys).not.toContain("203.0.113.1");
  });

  it("limits the password prompts in the settings", async () => {
    for (let i = 0; i < 10; i++) {
      expect(await deleteAccount({}, form({ password: `falsch-${i}` }))).toEqual({ error: "Das Passwort ist falsch." });
    }
    expect(await deleteAccount({}, form({ password: PASSWORD }))).toEqual({ error: TOO_MANY_ATTEMPTS });
    expect(await prisma.user.count({ where: { id: userId } })).toBe(1);
  });
});

describe("new accounts", () => {
  let next: string;
  const signUp = (email: string, path = next) =>
    register(undefined, form({ name: "Neu", email, password: PASSWORD, next: path }));

  beforeEach(async () => {
    const token = createInviteToken();
    next = `/einladung/${token}`;
    await prisma.household.create({
      data: {
        name: "Zuhause",
        invites: { create: { tokenHash: hashInviteToken(token), role: "EDITOR", expiresAt: inviteExpiry(), createdById: userId } },
      },
    });
  });

  it("needs an open invite, and answers the same for a known and a new address", async () => {
    const answers = async (path: string) => {
      await prisma.rateLimit.deleteMany();
      expect([await signUp(EMAIL, path), await signUp("neu@example.invalid", path)]).toEqual([INVITE_NEEDED, INVITE_NEEDED]);
    };
    await answers("");
    await answers("/dashboard");
    await answers(`/einladung/${createInviteToken()}`);
    for (const closed of [{ expiresAt: new Date(0) }, { expiresAt: inviteExpiry(), revokedAt: new Date() }, { revokedAt: null, acceptedAt: new Date() }]) {
      await prisma.householdInvite.updateMany({ data: closed });
      await answers(next);
    }
    expect(await prisma.user.count()).toBe(1);
  });

  it("leads a new account back to its invite", async () => {
    await signUp("neu@example.invalid");
    expect(request.signIn).toHaveBeenCalledWith("credentials", expect.objectContaining({ redirectTo: next }));
  });

  it("limits sign-ups per visitor and creates nothing beyond", async () => {
    await exhaust("registerIp", request.ip);
    expect(await signUp("neu@example.invalid")).toBe(TOO_MANY_ATTEMPTS);
    expect(await prisma.user.count()).toBe(1);
  });

  it("limits guest accounts", async () => {
    await exhaust("guestIp", request.ip);
    expect(await loginAsGuest()).toBe(TOO_MANY_ATTEMPTS);
    expect(await prisma.user.count({ where: { isGuest: true } })).toBe(0);
  });

  it("treats every spelling of an address as the same account", async () => {
    expect(await signUp(" Erika@Example.invalid ")).toBe("Diese E-Mail-Adresse ist bereits registriert.");
    expect(await signIn(PASSWORD, "ERIKA@example.invalid")).toMatchObject({ ok: true });

    await signUp("Neu@Example.invalid");
    expect(await prisma.user.count({ where: { email: "neu@example.invalid" } })).toBe(1);

    expect(await updateEmail({}, form({ email: "NEU@example.invalid", password: PASSWORD }))).toEqual({
      error: "Diese E-Mail-Adresse ist bereits vergeben.",
    });
    await updateEmail({}, form({ email: "Mustermann@Example.invalid", password: PASSWORD }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).email).toBe("mustermann@example.invalid");
  });
});

describe("links for an own account", () => {
  const signUp = (token: string, email = "neu@example.invalid") =>
    register(undefined, form({ name: "Neu", email, password: PASSWORD, next: `/einladung/${token}` }));

  beforeEach(async () => {
    await prisma.user.update({ where: { id: userId }, data: { canInvite: true } });
  });

  it("opens one account that belongs to no household of the inviter", async () => {
    await prisma.household.create({ data: { name: "Zuhause", memberships: { create: { userId, role: "OWNER" } } } });
    const token = (await createAccountInvite()).token!;
    await signUp(token);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: "neu@example.invalid" }, include: { memberships: true } });
    expect(user).toMatchObject({ memberships: [], canInvite: false });
    expect(await prisma.accountInvite.findFirst()).toMatchObject({ usedById: user.id, usedAt: expect.any(Date) });
    expect(request.signIn).toHaveBeenCalledWith("credentials", expect.objectContaining({ redirectTo: "/dashboard" }));

    expect(await signUp(token, "zwei@example.invalid")).toBe(INVITE_NEEDED);
    expect(await prisma.user.count()).toBe(2);
  });

  it("lets only one of several simultaneous sign-ups through", async () => {
    const token = (await createAccountInvite()).token!;
    await Promise.all([1, 2, 3, 4].map((n) => signUp(token, `neu${n}@example.invalid`)));
    expect(await prisma.user.count()).toBe(2);
  });

  it("keeps the link open when the address is taken", async () => {
    const token = (await createAccountInvite()).token!;
    expect(await signUp(token, EMAIL)).toBe("Diese E-Mail-Adresse ist bereits registriert.");
    expect(await loadAccountInvites(userId)).toHaveLength(1);
  });

  it("closes a link that is revoked or expired, for known addresses too", async () => {
    const token = (await createAccountInvite()).token!;
    const [{ id }] = (await loadAccountInvites(userId))!;
    await revokeAccountInvite(form({ inviteId: id }));
    expect([await signUp(token), await signUp(token, EMAIL)]).toEqual([INVITE_NEEDED, INVITE_NEEDED]);

    await prisma.accountInvite.updateMany({ data: { revokedAt: null, expiresAt: new Date(0) } });
    expect([await signUp(token), await signUp(token, EMAIL)]).toEqual([INVITE_NEEDED, INVITE_NEEDED]);
    expect(await prisma.user.count()).toBe(1);
  });

  it("is for the owner of the app only", async () => {
    await createAccountInvite();
    const [{ id }] = (await loadAccountInvites(userId))!;
    const other = await prisma.user.create({ data: { email: "andere@example.invalid", passwordHash: "x" } });
    request.userId = other.id;

    expect(await loadAccountInvites(other.id)).toBeNull();
    expect((await createAccountInvite()).token).toBeUndefined();
    await revokeAccountInvite(form({ inviteId: id }));
    expect(await loadAccountInvites(userId)).toHaveLength(1);
    expect(await prisma.accountInvite.count()).toBe(1);
  });

  it("stops at ten open links", async () => {
    for (let i = 0; i < 10; i++) expect(await createAccountInvite()).toHaveProperty("token");
    expect(await createAccountInvite()).toHaveProperty("error");
  });
});

describe("sessions", () => {
  it("ends every session on a password change, not before", async () => {
    // One token from before the version existed, one from today.
    const old = { id: userId };
    const other = await checkToken({}, { id: userId, sessionVersion: 0 });
    expect(await checkToken(old)).toEqual(old);
    expect(await checkToken(other!)).toEqual(other);

    const change = { current: PASSWORD, next: "ganz-neues-geheimnis", confirm: "ganz-neues-geheimnis" };
    await updatePassword({}, form(change));

    expect(await checkToken(old)).toBeNull();
    expect(await checkToken(other!)).toBeNull();
    // This device signs in again right away, with a ticket that works once.
    const [provider, { ticket, redirectTo }] = request.signIn.mock.calls[0];
    expect([provider, redirectTo]).toEqual(["ticket", "/dashboard/profil?tab=konto&passwort=neu"]);
    expect(await checkTicket(ticket)).toMatchObject({ id: userId, sessionVersion: 1 });
    expect(await checkTicket(ticket)).toBeNull();
    const result = await signIn(change.next);
    expect(result.ok && (await checkToken({}, result.user))).toMatchObject({ id: userId, sessionVersion: 1 });
  });

  it("ends the session of a deleted account", async () => {
    await prisma.user.delete({ where: { id: userId } });
    expect(await checkToken({ id: userId, sessionVersion: 0 })).toBeNull();
    expect(await checkToken({})).toBeNull();
  });
});
