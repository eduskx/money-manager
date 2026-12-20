"use server";

// Server actions for Web Push on this device. Only members who use bank
// sync can opt in: the only push the app sends is the consent reminder.

import { z } from "zod";

import { bankContext } from "@/lib/bank/context";
import { prisma } from "@/lib/prisma";

import { isPushServiceEndpoint, pushConfig } from "./config";
import { webPushSender } from "./send";

// Push services hand out https endpoints of a few hundred characters; the
// keys are base64url (p256dh: 65 bytes = 87 chars, auth: 16 bytes = 22 chars).
const base64url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/);
const endpointSchema = z.string().max(2000).refine(isPushServiceEndpoint);
const subscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({ p256dh: base64url.min(80).max(100), auth: base64url.min(16).max(30) }),
});

async function pushUser(): Promise<string | null> {
  if (!pushConfig()) return null;
  const ctx = await bankContext();
  return ctx?.userId ?? null;
}

/**
 * Stores this device's subscription (PushSubscription.toJSON()). The same
 * device signed in by another member moves to them: the endpoint is unique,
 * and a device should remind only the person using it now.
 */
export async function savePushSubscription(input: unknown): Promise<boolean> {
  const userId = await pushUser();
  if (!userId) return false;
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success) return false;
  const { endpoint, keys } = parsed.data;
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: { endpoint, p256dh: keys.p256dh, auth: keys.auth, userId },
    update: { p256dh: keys.p256dh, auth: keys.auth, userId },
  });
  return true;
}

/** Forgets this device (only if it belongs to the signed-in member). */
export async function removePushSubscription(endpoint: unknown): Promise<void> {
  const userId = await pushUser();
  const parsed = endpointSchema.safeParse(endpoint);
  if (!userId || !parsed.success) return;
  await prisma.pushSubscription.deleteMany({ where: { endpoint: parsed.data, userId } });
}

/** Is this device (by endpoint) subscribed for the signed-in member? */
export async function isPushSubscribed(endpoint: unknown): Promise<boolean> {
  const userId = await pushUser();
  const parsed = endpointSchema.safeParse(endpoint);
  if (!userId || !parsed.success) return false;
  const row = await prisma.pushSubscription.findFirst({ where: { endpoint: parsed.data, userId }, select: { id: true } });
  return row !== null;
}

/** Sends a test notification to this device, so the member sees it works. */
export async function sendTestPush(endpoint: unknown): Promise<boolean> {
  const config = pushConfig();
  const userId = await pushUser();
  const parsed = endpointSchema.safeParse(endpoint);
  if (!config || !userId || !parsed.success) return false;
  const sub = await prisma.pushSubscription.findFirst({ where: { endpoint: parsed.data, userId } });
  if (!sub) return false;
  const outcome = await webPushSender(config)(sub, {
    title: "Mitteilungen sind an",
    body: "So sieht die Erinnerung aus, bevor eine Bankfreigabe endet.",
    url: "/dashboard/profil?tab=bank",
    tag: "push-test",
  });
  if (outcome === "gone") await prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
  return outcome === "sent";
}
