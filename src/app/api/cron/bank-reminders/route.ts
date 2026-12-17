// Daily Vercel Cron (vercel.json): pushes a reminder to members whose bank
// consent ends soon. Vercel calls it with `Authorization: Bearer
// <CRON_SECRET>`; without that secret configured the route refuses
// everything, so nobody can trigger pushes from outside.

import { timingSafeEqual } from "node:crypto";

import { runConsentReminders } from "@/lib/bank/reminders";
import { pushConfig } from "@/lib/push/config";
import { webPushSender } from "@/lib/push/send";

export const dynamic = "force-dynamic";

function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const config = pushConfig();
  if (!config) return Response.json({ skipped: "web push not configured" });
  const summary = await runConsentReminders({ send: webPushSender(config) });
  return Response.json(summary);
}
