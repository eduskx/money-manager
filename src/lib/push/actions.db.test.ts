// Web Push opt-in against a real database: only bank-sync members can
// subscribe, only real push services are accepted, a device follows the
// person signed in on it, and nobody removes someone else's device.

import { randomBytes } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

import { isPushSubscribed, removePushSubscription, savePushSubscription } from "./actions";

const PHONE = "https://fcm.googleapis.com/fcm/send/phone";
const sub = (endpoint = PHONE) => ({ endpoint, keys: { p256dh: "B".repeat(87), auth: "c".repeat(22) } });

async function user(name: string) {
  return prisma.user.create({ data: { name, email: `${name}@example.invalid`, passwordHash: "x" } });
}

beforeEach(async () => {
  await resetDatabase();
  vi.stubEnv("BANK_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("BANK_SYNC_EMAILS", "edu@example.invalid,partner@example.invalid");
  vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
});

describe("push subscriptions", () => {
  it("stores a subscription for a bank-sync member", async () => {
    const edu = await user("edu");
    session.userId = edu.id;
    expect(await savePushSubscription(sub())).toBe(true);
    expect(await isPushSubscribed(PHONE)).toBe(true);
    expect(await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: PHONE } })).toMatchObject({
      userId: edu.id,
    });
  });

  it("refuses members without bank sync and made-up endpoints", async () => {
    const stranger = await user("stranger");
    session.userId = stranger.id;
    expect(await savePushSubscription(sub())).toBe(false);

    const edu = await user("edu");
    session.userId = edu.id;
    expect(await savePushSubscription(sub("https://example.com/push"))).toBe(false);
    expect(await savePushSubscription({ endpoint: PHONE, keys: { p256dh: "short", auth: "x" } })).toBe(false);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it("is off without VAPID keys", async () => {
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    const edu = await user("edu");
    session.userId = edu.id;
    expect(await savePushSubscription(sub())).toBe(false);
  });

  it("moves a shared device to whoever signs in, and only the owner removes it", async () => {
    const edu = await user("edu");
    const partner = await user("partner");
    session.userId = edu.id;
    await savePushSubscription(sub());

    session.userId = partner.id;
    expect(await isPushSubscribed(PHONE)).toBe(false);
    await savePushSubscription(sub());
    expect(await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint: PHONE } })).toMatchObject({
      userId: partner.id,
    });

    session.userId = edu.id;
    await removePushSubscription(PHONE);
    expect(await prisma.pushSubscription.count()).toBe(1);

    session.userId = partner.id;
    await removePushSubscription(PHONE);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });
});
