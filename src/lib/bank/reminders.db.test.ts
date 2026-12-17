// The daily consent reminder against a real database, with a fake push
// sender: each stage is pushed once per consent, only to the owner's
// devices, a dropped device is forgotten, and renewal starts over.

import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import type { PushPayload, PushSender, SendOutcome, StoredSubscription } from "@/lib/push/send";
import { resetDatabase } from "@/test/db";

import { REMINDER_URL, runConsentReminders } from "./reminders";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-17T07:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

function fakeSender(outcome: (sub: StoredSubscription) => SendOutcome = () => "sent") {
  const sent: { endpoint: string; payload: PushPayload }[] = [];
  const send: PushSender = async (sub, payload) => {
    sent.push({ endpoint: sub.endpoint, payload });
    return outcome(sub);
  };
  return { sent, send };
}

async function setup(validUntil: Date, devices = ["https://fcm.googleapis.com/fcm/send/edu-phone"]) {
  const edu = await prisma.user.create({ data: { name: "edu", email: "edu@example.invalid", passwordHash: "x" } });
  const partner = await prisma.user.create({
    data: { name: "partner", email: "partner@example.invalid", passwordHash: "x" },
  });
  const household = await prisma.household.create({
    data: {
      name: "Wir",
      memberships: {
        create: [
          { userId: edu.id, role: "OWNER" },
          { userId: partner.id, role: "EDITOR" },
        ],
      },
    },
  });
  const connection = await prisma.bankConnection.create({
    data: {
      householdId: household.id,
      userId: edu.id,
      aspspName: "DKB",
      aspspCountry: "DE",
      sessionIdSealed: "sealed",
      validUntil,
    },
  });
  for (const endpoint of devices) {
    await prisma.pushSubscription.create({ data: { endpoint, p256dh: "p".repeat(87), auth: "a".repeat(22), userId: edu.id } });
  }
  // The partner's phone must never get Edu's reminder.
  await prisma.pushSubscription.create({
    data: { endpoint: "https://fcm.googleapis.com/fcm/send/partner", p256dh: "p".repeat(87), auth: "a".repeat(22), userId: partner.id },
  });
  return { edu, partner, connection };
}

beforeEach(async () => {
  await resetDatabase();
});

describe("runConsentReminders", () => {
  it("does nothing while the end is further away than 14 days", async () => {
    await setup(at(20));
    const { sent, send } = fakeSender();
    expect(await runConsentReminders({ send, now: NOW })).toEqual({ due: 0, sent: 0, gone: 0, failed: 0 });
    expect(sent).toEqual([]);
  });

  it("pushes each stage once, to the owner's devices only", async () => {
    const { connection } = await setup(at(10), [
      "https://fcm.googleapis.com/fcm/send/edu-phone",
      "https://web.push.apple.com/edu-ipad",
    ]);
    const { sent, send } = fakeSender();

    expect(await runConsentReminders({ send, now: NOW })).toMatchObject({ due: 1, sent: 2 });
    expect(sent.map((s) => s.endpoint).sort()).toEqual([
      "https://fcm.googleapis.com/fcm/send/edu-phone",
      "https://web.push.apple.com/edu-ipad",
    ]);
    expect(sent[0].payload).toEqual({
      title: "Bankfreigabe läuft ab",
      body: "Deine DKB-Freigabe endet in 10 Tagen. Tippe, um sie zu verlängern.",
      url: REMINDER_URL,
      tag: `bank-consent-${connection.id}`,
    });

    // Same day again (cron retried): nothing new.
    expect(await runConsentReminders({ send, now: NOW })).toMatchObject({ due: 0 });
    // Seven days later 3 days are left: the next stage.
    expect(await runConsentReminders({ send, now: at(7) })).toMatchObject({ due: 1 });
    expect(sent.at(-1)?.payload.body).toContain("endet in 3 Tagen");
    // After the end: one last push, then silence.
    expect(await runConsentReminders({ send, now: at(11) })).toMatchObject({ due: 1 });
    expect(sent.at(-1)?.payload.title).toBe("Bankfreigabe abgelaufen");
    expect(await runConsentReminders({ send, now: at(12) })).toMatchObject({ due: 0 });
    expect((await prisma.bankConnection.findFirstOrThrow()).remindedStage).toBe(0);
  });

  it("keeps the stage open for a member without devices", async () => {
    const { edu } = await setup(at(5), []);
    const { sent, send } = fakeSender();
    await runConsentReminders({ send, now: NOW });
    expect(sent.every((s) => !s.endpoint.includes("partner"))).toBe(true);
    expect((await prisma.bankConnection.findFirstOrThrow()).remindedStage).toBeNull();

    // Opting in later still delivers the current stage.
    await prisma.pushSubscription.create({
      data: { endpoint: "https://fcm.googleapis.com/fcm/send/new", p256dh: "p".repeat(87), auth: "a".repeat(22), userId: edu.id },
    });
    expect(await runConsentReminders({ send, now: NOW })).toMatchObject({ due: 1, sent: 1 });
  });

  it("forgets a device the push service dropped", async () => {
    await setup(at(2), ["https://fcm.googleapis.com/fcm/send/old", "https://fcm.googleapis.com/fcm/send/live"]);
    const { send } = fakeSender((sub) => (sub.endpoint.endsWith("old") ? "gone" : "sent"));
    expect(await runConsentReminders({ send, now: NOW })).toMatchObject({ due: 1, sent: 1, gone: 1 });
    const left = await prisma.pushSubscription.findMany({ select: { endpoint: true }, orderBy: { endpoint: "asc" } });
    expect(left.map((s) => s.endpoint)).toEqual([
      "https://fcm.googleapis.com/fcm/send/live",
      "https://fcm.googleapis.com/fcm/send/partner",
    ]);
  });

  it("reminds about a consent the bank revoked early", async () => {
    const { connection } = await setup(at(90));
    await prisma.bankConnection.update({ where: { id: connection.id }, data: { invalidSince: at(-1) } });
    const { sent, send } = fakeSender();
    expect(await runConsentReminders({ send, now: NOW })).toMatchObject({ due: 1 });
    expect(sent[0].payload.title).toBe("Bankfreigabe abgelaufen");
  });
});
