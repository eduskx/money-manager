// Daily reminder before a bank consent ends (Vercel Cron, see
// src/app/api/cron/bank-reminders/route.ts). Server only.
//
// It reads only our own database: when a consent ends is stored at connect
// time (BankConnection.validUntil). Enable Banking is never called here; its
// terms forbid automated access, and nothing about the bank is needed.

import { prisma } from "@/lib/prisma";
import type { PushSender } from "@/lib/push/send";

import { isReminderDue, reminderStage, reminderText, REMINDER_STAGES } from "./reminder";
import { connectionState } from "./status";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Where a reminder leads: the profile, where every consent can be renewed. */
export const REMINDER_URL = "/dashboard/profil#bank-heading";

export type ReminderSummary = { due: number; sent: number; gone: number; failed: number };

export async function runConsentReminders(args: { send: PushSender; now?: Date }): Promise<ReminderSummary> {
  const now = args.now ?? new Date();
  const summary: ReminderSummary = { due: 0, sent: 0, gone: 0, failed: 0 };
  const horizon = new Date(now.getTime() + REMINDER_STAGES[0] * DAY_MS);

  const connections = await prisma.bankConnection.findMany({
    where: {
      OR: [{ invalidSince: { not: null } }, { validUntil: { lte: horizon } }],
      AND: [{ OR: [{ remindedStage: null }, { remindedStage: { gt: 0 } }] }],
      // Nobody to push to: keep the stage open, so a device that opts in
      // later still gets the reminder. The badge shows it in the app anyway.
      user: { pushSubscriptions: { some: {} } },
    },
    select: {
      id: true,
      aspspName: true,
      validUntil: true,
      invalidSince: true,
      remindedStage: true,
      user: { select: { pushSubscriptions: { select: { id: true, endpoint: true, p256dh: true, auth: true } } } },
    },
  });

  for (const c of connections) {
    const state = connectionState(c, now);
    const stage = reminderStage(state);
    if (!isReminderDue(stage, c.remindedStage)) continue;

    // Claim the stage before sending: if two runs overlap, only one of them
    // pushes. validUntil in the filter skips a consent renewed meanwhile.
    const claimed = await prisma.bankConnection.updateMany({
      where: {
        id: c.id,
        validUntil: c.validUntil,
        OR: [{ remindedStage: null }, { remindedStage: { gt: stage } }],
      },
      data: { remindedStage: stage },
    });
    if (claimed.count === 0) continue;
    summary.due++;

    const text = reminderText(c.aspspName, state);
    const payload = { ...text, url: REMINDER_URL, tag: `bank-consent-${c.id}` };
    for (const sub of c.user.pushSubscriptions) {
      const outcome = await args.send(sub, payload);
      summary[outcome]++;
      if (outcome === "gone") await prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
    }
  }
  return summary;
}
