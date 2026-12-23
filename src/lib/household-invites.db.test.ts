// Invites, roles, switching and leaving, against a real database.
//
// Same setup as household.db.test.ts: the server actions run unchanged, only
// the session and Next's request helpers are mocked. "Cannot" tests check
// the database afterwards, not only the returned message.

import bcrypt from "bcryptjs";
import type { HouseholdRole } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
  signIn: vi.fn(),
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
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
}));

import { prisma } from "@/lib/prisma";
import { addSavingsAccount, deleteAccount } from "@/lib/actions";
import {
  acceptInvite,
  changeMemberRole,
  createHousehold,
  createInvite,
  deleteHousehold,
  leaveHousehold,
  removeMember,
  renameHousehold,
  revokeInvite,
  switchHousehold,
} from "@/lib/household-actions";
import { getActiveHousehold, listHouseholds, loadInvitePreview } from "@/lib/household";
import { personalHouseholdId } from "@/lib/household-names";
import { hashInviteToken } from "@/lib/invites";
import { form, resetDatabase } from "@/test/db";

const PASSWORD = "richtig-geheim";

async function createUser(name: string, opts: { isGuest?: boolean } = {}) {
  return prisma.user.create({
    data: {
      name,
      email: `${name}@example.invalid`,
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      ...opts,
    },
  });
}

async function createHouseholdWith(name: string, members: [string, HouseholdRole][], id?: string) {
  const household = await prisma.household.create({ data: { id, name } });
  // One by one, so createdAt orders the members as listed.
  for (const [userId, role] of members) {
    await prisma.membership.create({ data: { userId, role, householdId: household.id } });
  }
  return household;
}

function actAs(userId: string) {
  session.userId = userId;
}

/** Runs an action that ends in redirect() and returns the target. */
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    const match = /^redirect:(.*)$/.exec((error as Error).message);
    if (match) return match[1];
    throw error;
  }
  return "";
}

async function roleOf(userId: string, householdId: string) {
  const m = await prisma.membership.findUnique({
    where: { userId_householdId: { userId, householdId } },
    select: { role: true },
  });
  return m?.role ?? null;
}

async function invite(householdId: string, role: "EDITOR" | "VIEWER" = "EDITOR") {
  const result = await createInvite({}, form({ householdId, role }));
  if (!result.token) throw new Error(result.error);
  return result.token;
}

// Fixture: Anna owns "Wir zwei" (Ben EDITOR, Vera VIEWER) and her personal
// household. Lena has only her personal household and gets invited.
let anna: { id: string };
let ben: { id: string };
let vera: { id: string };
let lena: { id: string };
let shared: { id: string };
let annaHome: { id: string };
let lenaHome: { id: string };

beforeEach(async () => {
  await resetDatabase();
  session.userId = null;

  anna = await createUser("anna");
  ben = await createUser("ben");
  vera = await createUser("vera");
  lena = await createUser("lena");

  annaHome = await createHouseholdWith("Persönlich", [[anna.id, "OWNER"]], personalHouseholdId(anna.id));
  lenaHome = await createHouseholdWith("Persönlich", [[lena.id, "OWNER"]], personalHouseholdId(lena.id));
  shared = await createHouseholdWith("Wir zwei", [
    [anna.id, "OWNER"],
    [ben.id, "EDITOR"],
    [vera.id, "VIEWER"],
  ]);
  await createHouseholdWith("Ben allein", [[ben.id, "OWNER"]]);
  await createHouseholdWith("Vera allein", [[vera.id, "OWNER"]]);
});

describe("creating invites", () => {
  it("an owner gets a token; only its hash is stored", async () => {
    actAs(anna.id);
    const token = await invite(shared.id, "VIEWER");

    const stored = await prisma.householdInvite.findMany();
    expect(stored).toHaveLength(1);
    expect(stored[0].tokenHash).toBe(hashInviteToken(token));
    expect(stored[0].tokenHash).not.toBe(token);
    expect(stored[0].role).toBe("VIEWER");
    expect(stored[0].expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
  });

  it("editors, viewers and non-members cannot invite", async () => {
    for (const user of [ben, vera, lena]) {
      actAs(user.id);
      const result = await createInvite({}, form({ householdId: shared.id, role: "EDITOR" }));
      expect(result.token).toBeUndefined();
    }
    expect(await prisma.householdInvite.count()).toBe(0);
  });

  it("an invite can never grant OWNER", async () => {
    actAs(anna.id);
    const result = await createInvite({}, form({ householdId: shared.id, role: "OWNER" }));
    expect(result.token).toBeUndefined();
    expect(await prisma.householdInvite.count()).toBe(0);
  });

  it("guests cannot invite", async () => {
    const guest = await createUser("gast", { isGuest: true });
    const home = await createHouseholdWith("Gast", [[guest.id, "OWNER"]]);
    actAs(guest.id);
    const result = await createInvite({}, form({ householdId: home.id, role: "EDITOR" }));
    expect(result.error).toBeDefined();
    expect(await prisma.householdInvite.count()).toBe(0);
  });
});

describe("accepting invites", () => {
  it("adds the member with the invited role and makes the household active", async () => {
    actAs(anna.id);
    const token = await invite(shared.id, "EDITOR");

    actAs(lena.id);
    expect(await redirectOf(() => acceptInvite({}, form({ token })))).toBe("/dashboard");

    expect(await roleOf(lena.id, shared.id)).toBe("EDITOR");
    expect((await getActiveHousehold(lena.id)).id).toBe(shared.id);
  });

  it("works only once", async () => {
    actAs(anna.id);
    const token = await invite(shared.id);

    actAs(lena.id);
    await redirectOf(() => acceptInvite({}, form({ token })));
    const mallory = await createUser("mallory");
    await createHouseholdWith("M", [[mallory.id, "OWNER"]]);
    actAs(mallory.id);
    const result = await acceptInvite({}, form({ token }));

    expect(result.error).toBeDefined();
    expect(await roleOf(mallory.id, shared.id)).toBeNull();
  });

  it("rejects expired, revoked and unknown tokens", async () => {
    actAs(anna.id);
    const expired = await invite(shared.id);
    await prisma.householdInvite.updateMany({
      where: { tokenHash: hashInviteToken(expired) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const revoked = await invite(shared.id);
    const row = await prisma.householdInvite.findUniqueOrThrow({
      where: { tokenHash: hashInviteToken(revoked) },
    });
    await revokeInvite(form({ inviteId: row.id }));

    actAs(lena.id);
    for (const token of [expired, revoked, "A".repeat(43), "kaputt"]) {
      const result = await acceptInvite({}, form({ token }));
      expect(result.error).toBeDefined();
    }
    expect(await roleOf(lena.id, shared.id)).toBeNull();
  });

  it("only an owner of the household can revoke", async () => {
    actAs(anna.id);
    await invite(shared.id);
    const row = await prisma.householdInvite.findFirstOrThrow();

    actAs(ben.id);
    await revokeInvite(form({ inviteId: row.id }));
    expect((await prisma.householdInvite.findFirstOrThrow()).revokedAt).toBeNull();
  });

  it("an existing member does not use up the link", async () => {
    actAs(anna.id);
    const token = await invite(shared.id, "VIEWER");

    actAs(ben.id);
    await redirectOf(() => acceptInvite({}, form({ token })));
    expect(await roleOf(ben.id, shared.id)).toBe("EDITOR"); // unchanged

    actAs(lena.id);
    await redirectOf(() => acceptInvite({}, form({ token })));
    expect(await roleOf(lena.id, shared.id)).toBe("VIEWER");
  });

  it("guests cannot accept", async () => {
    actAs(anna.id);
    const token = await invite(shared.id);
    const guest = await createUser("gast", { isGuest: true });
    actAs(guest.id);
    const result = await acceptInvite({}, form({ token }));
    expect(result.error).toBeDefined();
    expect(await roleOf(guest.id, shared.id)).toBeNull();
  });

  it("an invited viewer cannot change anything", async () => {
    actAs(anna.id);
    const token = await invite(shared.id, "VIEWER");
    actAs(lena.id);
    await redirectOf(() => acceptInvite({}, form({ token })));

    await addSavingsAccount();
    expect(await prisma.savingsAccount.count({ where: { householdId: shared.id } })).toBe(0);
  });
});

describe("switching", () => {
  it("switches only into own households", async () => {
    actAs(ben.id);
    expect(await redirectOf(() => switchHousehold(form({ householdId: shared.id })))).toBe(
      "/dashboard",
    );
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ben.id } })).activeHouseholdId).toBe(
      shared.id,
    );

    actAs(lena.id);
    await redirectOf(() => switchHousehold(form({ householdId: shared.id })));
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: lena.id } })).activeHouseholdId,
    ).toBeNull();
  });

  it("a stale active household falls back to the oldest membership", async () => {
    await prisma.user.update({ where: { id: lena.id }, data: { activeHouseholdId: shared.id } });
    expect((await getActiveHousehold(lena.id)).id).toBe(lenaHome.id);
  });

  it("lists households with role and member initials", async () => {
    const list = await listHouseholds(anna.id);
    expect(list.map((h) => h.name)).toEqual(["Persönlich", "Wir zwei"]);
    expect(list[1]).toMatchObject({ role: "OWNER", memberCount: 3, initials: ["A", "B", "V"] });
  });

  it("an invited person sees whose household it is, not a second Persönlich", async () => {
    actAs(anna.id);
    const token = await invite(annaHome.id);
    expect((await loadInvitePreview(token))?.householdName).toBe("Haushalt von anna");

    await prisma.membership.create({
      data: { userId: lena.id, householdId: annaHome.id, role: "EDITOR" },
    });
    expect((await listHouseholds(lena.id)).map((h) => h.name)).toEqual([
      "Persönlich",
      "Haushalt von anna",
    ]);
    expect((await listHouseholds(anna.id))[0].name).toBe("Persönlich");
  });

  it("creating a household makes the creator owner and switches to it", async () => {
    actAs(lena.id);
    expect(await redirectOf(() => createHousehold())).toBe("/dashboard/haushalt");
    const active = await getActiveHousehold(lena.id);
    expect(active).toMatchObject({ name: "Neuer Haushalt", role: "OWNER" });
  });

  it("only owners rename", async () => {
    actAs(ben.id);
    await renameHousehold(form({ id: shared.id, name: "Gekapert" }));
    actAs(anna.id);
    await renameHousehold(form({ id: annaHome.id, name: "Anna" }));
    const names = await prisma.household.findMany({
      where: { id: { in: [shared.id, annaHome.id] } },
      orderBy: { name: "asc" },
    });
    expect(names.map((h) => h.name)).toEqual(["Anna", "Wir zwei"]);
  });
});

describe("roles", () => {
  const change = (membershipOf: { id: string }, role: HouseholdRole) =>
    prisma.membership
      .findUniqueOrThrow({
        where: { userId_householdId: { userId: membershipOf.id, householdId: shared.id } },
      })
      .then((m) => changeMemberRole({}, form({ membershipId: m.id, role })));

  it("an owner changes roles", async () => {
    actAs(anna.id);
    expect((await change(vera, "EDITOR")).ok).toBeDefined();
    expect(await roleOf(vera.id, shared.id)).toBe("EDITOR");
  });

  it("non-owners cannot change roles", async () => {
    actAs(ben.id);
    expect((await change(ben, "OWNER")).error).toBeDefined();
    expect(await roleOf(ben.id, shared.id)).toBe("EDITOR");
  });

  it("the last owner cannot demote themselves", async () => {
    actAs(anna.id);
    expect((await change(anna, "EDITOR")).error).toBeDefined();
    expect(await roleOf(anna.id, shared.id)).toBe("OWNER");
  });

  it("an owner removes others; editors cannot", async () => {
    const veraMembership = await prisma.membership.findUniqueOrThrow({
      where: { userId_householdId: { userId: vera.id, householdId: shared.id } },
    });
    actAs(ben.id);
    await removeMember(form({ membershipId: veraMembership.id }));
    expect(await roleOf(vera.id, shared.id)).toBe("VIEWER");

    actAs(anna.id);
    await removeMember(form({ membershipId: veraMembership.id }));
    expect(await roleOf(vera.id, shared.id)).toBeNull();
  });
});

describe("leaving and the last owner", () => {
  it("when the last owner leaves, the longest-standing editor takes over", async () => {
    actAs(anna.id);
    expect(await redirectOf(() => leaveHousehold({}, form({ householdId: shared.id })))).toBe(
      "/dashboard",
    );
    expect(await roleOf(anna.id, shared.id)).toBeNull();
    expect(await roleOf(ben.id, shared.id)).toBe("OWNER");
    expect(await roleOf(vera.id, shared.id)).toBe("VIEWER");
  });

  it("a viewer takes over when no editor is left", async () => {
    await prisma.membership.deleteMany({ where: { userId: ben.id, householdId: shared.id } });
    actAs(anna.id);
    await redirectOf(() => leaveHousehold({}, form({ householdId: shared.id })));
    expect(await roleOf(vera.id, shared.id)).toBe("OWNER");
  });

  it("deleting the account hands ownership over as well", async () => {
    actAs(anna.id);
    await deleteAccount({}, form({ password: PASSWORD }));
    expect(await prisma.user.findUnique({ where: { id: anna.id } })).toBeNull();
    expect(await prisma.household.findUnique({ where: { id: annaHome.id } })).toBeNull();
    expect(await roleOf(ben.id, shared.id)).toBe("OWNER");
  });

  it("cannot leave a household you are alone in, or your only one", async () => {
    actAs(lena.id);
    expect((await leaveHousehold({}, form({ householdId: lenaHome.id }))).error).toBeDefined();
    expect(await roleOf(lena.id, lenaHome.id)).toBe("OWNER");
  });

  it("only owners delete a household, and not their last one", async () => {
    actAs(ben.id);
    expect((await deleteHousehold({}, form({ householdId: shared.id }))).error).toBeDefined();
    actAs(lena.id);
    expect((await deleteHousehold({}, form({ householdId: lenaHome.id }))).error).toBeDefined();
    expect(await prisma.household.count({ where: { id: { in: [shared.id, lenaHome.id] } } })).toBe(2);

    actAs(anna.id);
    await redirectOf(() => deleteHousehold({}, form({ householdId: shared.id })));
    expect(await prisma.household.findUnique({ where: { id: shared.id } })).toBeNull();
  });
});
