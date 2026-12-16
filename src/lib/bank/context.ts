// Who is asking, for bank sync actions and the callback route. Server only.

import { headers } from "next/headers";

import { auth } from "@/auth";
import { getActiveHousehold, type HouseholdAccess } from "@/lib/household";
import { prisma } from "@/lib/prisma";

import type { PsuContext } from "./client";
import { bankConfig, bankSyncAllowed, type BankConfig } from "./config";

export const STATE_COOKIE = "mb_bank_state";
export const STATE_COOKIE_PATH = "/api/bank";
/** The bank approval must finish within this time. */
export const STATE_COOKIE_MAX_AGE = 15 * 60;

export type BankContext = {
  userId: string;
  household: HouseholdAccess;
  config: BankConfig;
};

/**
 * The signed-in user, their active household and the bank config, or null
 * when bank sync is off for them (not configured, guest, not allowlisted).
 */
export async function bankContext(): Promise<BankContext | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;
  const config = bankConfig();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, isGuest: true },
  });
  if (!user || !bankSyncAllowed(user, config) || !config) return null;
  return { userId, household: await getActiveHousehold(userId), config };
}

/**
 * Should the dashboard fetch bank transactions on its own for this member?
 * Only with bank sync allowed and at least one connection in the household
 * that is still approved. One cheap query; the layout calls it per request.
 */
export async function hasLiveBankConnection(
  user: { id: string; email: string; isGuest: boolean },
  householdId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!bankSyncAllowed(user, bankConfig())) return false;
  const live = await prisma.bankConnection.findFirst({
    where: { userId: user.id, householdId, invalidSince: null, validUntil: { gt: now } },
    select: { id: true },
  });
  return live !== null;
}

/** PSU headers for a fetch the member started (see PsuContext). */
export async function psuContext(): Promise<PsuContext> {
  const h = await headers();
  return {
    ipAddress: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "0.0.0.0",
    userAgent: h.get("user-agent") || "Monatsblick",
  };
}

/** The state cookie: the CSRF value plus the household the approval is for. */
export function encodeState(value: { state: string; householdId: string }): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function decodeState(raw: string | undefined): { state: string; householdId: string } | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      typeof value === "object" &&
      value !== null &&
      "state" in value &&
      "householdId" in value &&
      typeof value.state === "string" &&
      typeof value.householdId === "string"
    ) {
      return { state: value.state, householdId: value.householdId };
    }
  } catch {
    // Broken cookie: treat as missing.
  }
  return null;
}
