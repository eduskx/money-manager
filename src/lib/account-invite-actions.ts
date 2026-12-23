"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { openAccountInvites } from "@/lib/account-invites";
import { createInviteToken, hashInviteToken, inviteExpiry, MAX_OPEN_INVITES } from "@/lib/invites";
import { FAILED } from "@/lib/messages";
import { prisma } from "@/lib/prisma";

export type AccountInviteState = { error?: string; token?: string };

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return session.user.id;
}

/** Creates a link for one new account. The token is returned only here. */
export async function createAccountInvite(): Promise<AccountInviteState> {
  const userId = await requireUserId();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { canInvite: true } });
  if (!user?.canInvite) return { error: FAILED };

  const open = await prisma.accountInvite.count({ where: { createdById: userId, ...openAccountInvites() } });
  if (open >= MAX_OPEN_INVITES) return { error: "Zu viele offene Links. Zieh erst einen zurück." };

  const token = createInviteToken();
  await prisma.accountInvite.create({
    data: { tokenHash: hashInviteToken(token), createdById: userId, expiresAt: inviteExpiry() },
  });
  revalidatePath("/dashboard/profil");
  return { token };
}

/** Closes an own link that nobody has used yet. */
export async function revokeAccountInvite(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  await prisma.accountInvite.updateMany({
    where: { id: String(formData.get("inviteId") ?? ""), createdById: userId, usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  revalidatePath("/dashboard/profil");
}
