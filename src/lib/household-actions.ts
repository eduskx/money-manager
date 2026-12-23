"use server";

// Server actions for households: create, rename, switch, invite, roles,
// leave, delete. The data actions (months, entries, accounts) stay in
// actions.ts; this file is about who belongs where.
//
// Every action re-checks the caller's membership on the server. Ids from a
// form are only ever used together with that check (requireMembership or a
// `memberOf` filter), never on their own.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { auth } from "@/auth";
import { prepareSessionEnd } from "@/lib/bank/sync";
import { prisma } from "@/lib/prisma";
import {
  handOverOwnership,
  lockHousehold,
  memberOf,
  requireMembership,
} from "@/lib/household";
import { isHouseholdRole, isInvitableRole } from "@/lib/household-roles";
import {
  createInviteToken,
  hashInviteToken,
  inviteExpiry,
  isPlausibleToken,
  MAX_HOUSEHOLDS,
  MAX_OPEN_INVITES,
} from "@/lib/invites";
import { CHECK_INPUT } from "@/lib/messages";

export type HouseholdActionState = { error?: string; ok?: string };
export type CreateInviteState = { error?: string; token?: string };

const GUEST_ERROR =
  "Das geht im Gast-Modus nicht. Registriere dich, um Haushalte zu teilen.";

async function requireUser(): Promise<{ id: string; isGuest: boolean }> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, isGuest: true },
  });
  if (!user) redirect("/login");
  return user;
}

function revalidateDashboard() {
  revalidatePath("/dashboard", "layout");
}

const NameSchema = z.string().trim().min(1).max(60);

// ---------------------------------------------------------------------------
// Create, rename, switch
// ---------------------------------------------------------------------------

/**
 * Legt einen Haushalt an – sofort, mit Platzhalter-Namen (die Regel der App:
 * erst anlegen, dann per Stift benennen). Der Ersteller wird Owner, der neue
 * Haushalt ist danach aktiv, und es geht direkt zu seinen Einstellungen.
 */
export async function createHousehold(): Promise<void> {
  const user = await requireUser();

  const count = await prisma.membership.count({ where: { userId: user.id } });
  if (count >= MAX_HOUSEHOLDS) return;

  const household = await prisma.household.create({
    data: {
      name: "Neuer Haushalt",
      memberships: { create: { userId: user.id, role: "OWNER" } },
    },
    select: { id: true },
  });
  await prisma.user.update({
    where: { id: user.id },
    data: { activeHouseholdId: household.id },
  });

  revalidateDashboard();
  redirect("/dashboard/haushalt");
}

/** Umbenennen: nur Owner. Signatur passt zu EditableName (id + name). */
export async function renameHousehold(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const name = NameSchema.safeParse(formData.get("name"));
  if (!id || !name.success) return;

  await prisma.household.updateMany({
    where: { id, ...memberOf(user.id, "OWNER") },
    data: { name: name.data },
  });
  revalidateDashboard();
}

/** Wechselt den aktiven Haushalt – nur in einen, in dem man Mitglied ist. */
export async function switchHousehold(formData: FormData): Promise<void> {
  const user = await requireUser();
  const householdId = String(formData.get("householdId") ?? "");
  const access = await requireMembership(user.id, householdId, "VIEWER");
  if (!access) return;

  await prisma.user.update({
    where: { id: user.id },
    data: { activeHouseholdId: householdId },
  });
  revalidateDashboard();
  // Back to the month view: a page like /dashboard/sparkonten/<id> belongs
  // to the previous household and would be empty in the new one.
  redirect("/dashboard");
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

/**
 * Erstellt einen Einladungs-Link. Nur Owner, nicht im Gast-Modus. Der Token
 * geht genau einmal an den Aufrufer zurück; gespeichert wird nur sein Hash.
 * Den vollständigen Link baut der Client mit seiner eigenen Origin.
 */
export async function createInvite(
  _prev: CreateInviteState,
  formData: FormData,
): Promise<CreateInviteState> {
  const user = await requireUser();
  if (user.isGuest) return { error: GUEST_ERROR };

  const householdId = String(formData.get("householdId") ?? "");
  const role = formData.get("role");
  if (!isInvitableRole(role)) return { error: "Bitte wähle eine Rolle." };

  const access = await requireMembership(user.id, householdId, "OWNER");
  if (!access) return { error: "Nur Inhaber können einladen." };

  const open = await prisma.householdInvite.count({
    where: {
      householdId,
      acceptedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
  });
  if (open >= MAX_OPEN_INVITES) {
    return { error: "Zu viele offene Einladungen. Zieh erst eine zurück." };
  }

  const token = createInviteToken();
  await prisma.householdInvite.create({
    data: {
      tokenHash: hashInviteToken(token),
      role,
      householdId,
      createdById: user.id,
      expiresAt: inviteExpiry(),
    },
  });
  revalidateDashboard();
  return { token };
}

/** Zieht eine offene Einladung zurück. Nur Owner des Haushalts. */
export async function revokeInvite(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("inviteId") ?? "");
  if (!id) return;

  await prisma.householdInvite.updateMany({
    where: {
      id,
      acceptedAt: null,
      revokedAt: null,
      household: memberOf(user.id, "OWNER"),
    },
    data: { revokedAt: new Date() },
  });
  revalidateDashboard();
}

/**
 * Nimmt eine Einladung an. Einmalig: Der Verbrauch ist EIN bedingtes UPDATE
 * (noch offen, nicht zurückgezogen, nicht abgelaufen) – zwei gleichzeitige
 * Klicks können den Link nicht zweimal einlösen. Wer schon Mitglied ist,
 * verbraucht ihn nicht, damit er für die gemeinte Person gültig bleibt.
 */
export async function acceptInvite(
  _prev: HouseholdActionState,
  formData: FormData,
): Promise<HouseholdActionState> {
  const user = await requireUser();
  if (user.isGuest) {
    return { error: "Mit einem Gast-Konto kannst du keiner Einladung folgen. Melde dich mit deinem eigenen Konto an." };
  }

  const token = String(formData.get("token") ?? "");
  const invalid = { error: "Diese Einladung ist nicht mehr gültig. Bitte um einen neuen Link." };
  if (!isPlausibleToken(token)) return invalid;

  const tokenHash = hashInviteToken(token);
  const result = await prisma.$transaction(async (tx) => {
    const invite = await tx.householdInvite.findUnique({
      where: { tokenHash },
      select: { id: true, householdId: true, role: true },
    });
    if (!invite) return "invalid" as const;

    const existing = await tx.membership.findUnique({
      where: { userId_householdId: { userId: user.id, householdId: invite.householdId } },
      select: { id: true },
    });
    if (!existing) {
      const count = await tx.membership.count({ where: { userId: user.id } });
      if (count >= MAX_HOUSEHOLDS) return "limit" as const;

      const consumed = await tx.householdInvite.updateMany({
        where: {
          id: invite.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { acceptedAt: new Date(), acceptedById: user.id },
      });
      if (consumed.count !== 1) return "invalid" as const;

      await tx.membership.create({
        data: { userId: user.id, householdId: invite.householdId, role: invite.role },
      });
    }
    await tx.user.update({
      where: { id: user.id },
      data: { activeHouseholdId: invite.householdId },
    });
    return "ok" as const;
  });

  if (result === "invalid") return invalid;
  if (result === "limit") {
    return { error: `Du bist schon in ${MAX_HOUSEHOLDS} Haushalten. Verlass erst einen.` };
  }
  revalidateDashboard();
  redirect("/dashboard");
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

/**
 * Ändert die Rolle eines Mitglieds. Nur Owner. Danach muss der Haushalt noch
 * mindestens einen Owner haben – sonst wird nichts geändert (gilt auch, wenn
 * der einzige Owner sich selbst herabstufen will).
 */
export async function changeMemberRole(
  _prev: HouseholdActionState,
  formData: FormData,
): Promise<HouseholdActionState> {
  const user = await requireUser();
  const membershipId = String(formData.get("membershipId") ?? "");
  const role = formData.get("role");
  if (!membershipId || !isHouseholdRole(role)) return { error: CHECK_INPUT };

  const target = await prisma.membership.findFirst({
    where: { id: membershipId, household: memberOf(user.id, "OWNER") },
    select: { householdId: true },
  });
  if (!target) return { error: "Nur Inhaber können Rollen ändern." };

  const ok = await prisma.$transaction(async (tx) => {
    await lockHousehold(tx, target.householdId);
    if (!(await stillOwner(tx, user.id, target.householdId))) throw new LastOwnerError();
    await tx.membership.update({ where: { id: membershipId }, data: { role } });
    const owners = await tx.membership.count({
      where: { householdId: target.householdId, role: "OWNER" },
    });
    if (owners === 0) throw new LastOwnerError();
    return true;
  }).catch((error: unknown) => {
    if (error instanceof LastOwnerError) return false;
    throw error;
  });
  if (!ok) return { error: "Ein Haushalt braucht mindestens einen Inhaber." };

  revalidateDashboard();
  return { ok: "Rolle geändert." };
}

class LastOwnerError extends Error {}

// Re-checked after the lock: the first check ran before it, and another owner
// may have changed the caller's role in between.
async function stillOwner(
  tx: Prisma.TransactionClient,
  userId: string,
  householdId: string,
): Promise<boolean> {
  const me = await tx.membership.findUnique({
    where: { userId_householdId: { userId, householdId } },
    select: { role: true },
  });
  return me?.role === "OWNER";
}

/** Entfernt ein anderes Mitglied. Nur Owner; sich selbst: „Verlassen". */
export async function removeMember(formData: FormData): Promise<void> {
  const user = await requireUser();
  const membershipId = String(formData.get("membershipId") ?? "");
  if (!membershipId) return;

  const target = await prisma.membership.findFirst({
    where: {
      id: membershipId,
      userId: { not: user.id },
      household: memberOf(user.id, "OWNER"),
    },
    select: { householdId: true },
  });
  if (!target) return;

  // Locked like every membership change; the hand-over only matters if two
  // owners remove each other at the same moment.
  await prisma.$transaction(async (tx) => {
    await lockHousehold(tx, target.householdId);
    if (!(await stillOwner(tx, user.id, target.householdId))) return;
    await tx.membership.deleteMany({ where: { id: membershipId } });
    await handOverOwnership(tx, target.householdId);
  });
  revalidateDashboard();
}

/**
 * Verlässt einen Haushalt. Nicht erlaubt, wenn man allein drin ist (dann ist
 * es „Löschen") oder es der letzte eigene Haushalt wäre. War man der letzte
 * Owner, übernimmt das dienstälteste Mitglied.
 */
export async function leaveHousehold(
  _prev: HouseholdActionState,
  formData: FormData,
): Promise<HouseholdActionState> {
  const user = await requireUser();
  const householdId = String(formData.get("householdId") ?? "");
  const access = await requireMembership(user.id, householdId, "VIEWER");
  if (!access) return { error: "Du bist kein Mitglied dieses Haushalts." };

  const result = await prisma.$transaction(async (tx) => {
    await lockHousehold(tx, householdId);
    const [members, mine] = await Promise.all([
      tx.membership.count({ where: { householdId } }),
      tx.membership.count({ where: { userId: user.id } }),
    ]);
    if (members <= 1) return "alone" as const;
    if (mine <= 1) return "last" as const;
    await tx.membership.delete({
      where: { userId_householdId: { userId: user.id, householdId } },
    });
    await handOverOwnership(tx, householdId);
    return "ok" as const;
  });

  if (result === "alone") {
    return { error: "Du bist allein in diesem Haushalt. Lösch ihn stattdessen." };
  }
  if (result === "last") {
    return { error: "Das ist dein einziger Haushalt. Leg erst einen anderen an." };
  }
  revalidateDashboard();
  redirect("/dashboard");
}

/**
 * Löscht einen Haushalt samt Monaten, Vorlage und Sparkonten – für ALLE
 * Mitglieder. Nur Owner, und nicht den letzten eigenen Haushalt.
 */
export async function deleteHousehold(
  _prev: HouseholdActionState,
  formData: FormData,
): Promise<HouseholdActionState> {
  const user = await requireUser();
  const householdId = String(formData.get("householdId") ?? "");
  const access = await requireMembership(user.id, householdId, "OWNER");
  if (!access) return { error: "Nur Inhaber können einen Haushalt löschen." };

  const mine = await prisma.membership.count({ where: { userId: user.id } });
  if (mine <= 1) {
    return { error: "Das ist dein einziger Haushalt. Leg erst einen anderen an." };
  }

  // Bank connections go with the household, so end their consents too.
  const endBankSessions = await prepareSessionEnd({ householdId });
  await prisma.household.delete({ where: { id: householdId } });
  await endBankSessions();
  revalidateDashboard();
  redirect("/dashboard");
}
