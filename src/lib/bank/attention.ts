// Bank consents the signed-in member has to renew soon. Server only.
// Feeds the badge on the profile avatar (every header) and the hint at the
// top of the profile, so it is cached per request and costs one query.

import { cache } from "react";

import { getActiveHousehold } from "@/lib/household";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/user";

import { bankConfig, bankSyncAllowed } from "./config";
import { endsIn, REMINDER_STAGES } from "./reminder";
import { connectionState, type ConnectionState } from "./status";

const DAY_MS = 24 * 60 * 60 * 1000;

export type ConsentAttention = { id: string; bank: string; state: ConnectionState; text: string };

/** Own connections of the active household that end within 14 days or have ended. */
export const loadConsentAttention = cache(async (): Promise<ConsentAttention[]> => {
  // getSessionUser and getActiveHousehold are cached per request: the
  // header has already loaded them, so only the query below is new.
  const user = await getSessionUser();
  if (!user || !bankSyncAllowed(user, bankConfig())) return [];
  const household = await getActiveHousehold(user.id);
  const now = new Date();
  const rows = await prisma.bankConnection.findMany({
    where: {
      userId: user.id,
      householdId: household.id,
      OR: [{ invalidSince: { not: null } }, { validUntil: { lte: new Date(now.getTime() + REMINDER_STAGES[0] * DAY_MS) } }],
    },
    orderBy: { validUntil: "asc" },
    select: { id: true, aspspName: true, validUntil: true, invalidSince: true },
  });
  return rows.map((r) => {
    const state = connectionState(r, now);
    const text =
      state.kind === "expired"
        ? `Deine ${r.aspspName}-Freigabe ist abgelaufen`
        : `Deine ${r.aspspName}-Freigabe ${endsIn(state.daysLeft)}`;
    return { id: r.id, bank: r.aspspName, state, text };
  });
});
