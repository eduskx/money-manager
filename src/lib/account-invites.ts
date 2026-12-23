// Links that unlock sign-up for one new account of its own (AccountInvite).
// Server only. Links into a household are HouseholdInvite, see household.ts.

import type { Prisma } from "@prisma/client";

import { hashInviteToken, isPlausibleToken } from "@/lib/invites";
import { prisma } from "@/lib/prisma";

const DAY = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "long" });

export type AccountInviteView = { id: string; validUntil: string };

export const openAccountInvites = () =>
  ({ usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }) satisfies Prisma.AccountInviteWhereInput;

/** The open links of this person, null = may not create any. */
export async function loadAccountInvites(userId: string): Promise<AccountInviteView[] | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      canInvite: true,
      accountInvitesCreated: {
        where: openAccountInvites(),
        orderBy: { createdAt: "desc" },
        select: { id: true, expiresAt: true },
      },
    },
  });
  if (!user?.canInvite) return null;
  return user.accountInvitesCreated.map(({ id, expiresAt }) => ({ id, validUntil: DAY.format(expiresAt) }));
}

/** What the invite page shows: who invites. Null = no such link, or closed. */
export async function findOpenAccountInvite(token: string): Promise<{ inviterName: string | null } | null> {
  if (!isPlausibleToken(token)) return null;
  const invite = await prisma.accountInvite.findFirst({
    where: { tokenHash: hashInviteToken(token), ...openAccountInvites() },
    select: { createdBy: { select: { name: true } } },
  });
  return invite && { inviterName: invite.createdBy.name?.trim() || null };
}

/**
 * Creates the account and uses the link up, both or neither. One conditional
 * update decides, so two sign-ups at once can't share a link. False = the link
 * is closed.
 */
export async function createInvitedUser(token: string, data: Prisma.UserCreateInput): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const link = { tokenHash: hashInviteToken(token) };
    const { count } = await db.accountInvite.updateMany({
      where: { ...link, ...openAccountInvites() },
      data: { usedAt: new Date() },
    });
    if (count === 0) return false;
    const user = await db.user.create({ data, select: { id: true } });
    await db.accountInvite.update({ where: link, data: { usedById: user.id } });
    return true;
  });
}
