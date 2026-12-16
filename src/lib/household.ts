// Haushalte: wem Monate, Vorlage und Sparkonten gehören – und wer sie lesen
// oder ändern darf.
//
// Die eine Regel für jeden Datenzugriff: Ein Datensatz ist nur über einen
// Haushalt erreichbar, in dem der Nutzer Mitglied ist, und zum Ändern braucht
// er mindestens die Rolle EDITOR. Zwei Werkzeuge setzen das um:
//
//   * `memberOf(userId, minRole)` ist ein Prisma-Filter für Abfragen über
//     eine Relation, z. B. `{ id, month: { household: memberOf(userId, "EDITOR") } }`.
//     Besitzprüfung und Abfrage sind damit EINE Anfrage – wer nicht Mitglied
//     ist, bekommt schlicht nichts zurück.
//   * `requireMembership(userId, householdId, minRole)` für Actions, die
//     direkt mit einer Haushalts-ID arbeiten (z. B. Monat anlegen).
//
// Nie nur über die ID eines Datensatzes filtern: IDs stehen in Formularen und
// lassen sich von Hand ändern.

import { cache } from "react";
import type { HouseholdRole, Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { hasRole, rolesAtLeast } from "@/lib/household-roles";

/** Prisma-Filter: Haushalte, in denen `userId` mindestens `minRole` hat. */
export function memberOf(
  userId: string,
  minRole: HouseholdRole,
): Prisma.HouseholdWhereInput {
  return {
    memberships: { some: { userId, role: { in: rolesAtLeast(minRole) } } },
  };
}

export type HouseholdAccess = {
  id: string;
  name: string;
  carryOver: boolean;
  role: HouseholdRole;
};

/**
 * Die Mitgliedschaft von `userId` in `householdId` mit mindestens `minRole` –
 * oder null. Actions brechen bei null ab, statt etwas zu verraten.
 */
export async function requireMembership(
  userId: string,
  householdId: string,
  minRole: HouseholdRole,
): Promise<HouseholdAccess | null> {
  const membership = await prisma.membership.findUnique({
    where: { userId_householdId: { userId, householdId } },
    select: {
      role: true,
      household: { select: { id: true, name: true, carryOver: true } },
    },
  });
  if (!membership || !hasRole(membership.role, minRole)) return null;
  return { ...membership.household, role: membership.role };
}

// Feste IDs für den persönlichen Haushalt – dieselben, die die Migration
// vergeben hat. Dadurch ist das Anlegen idempotent: Zwei gleichzeitige
// Anfragen erzeugen keinen zweiten Haushalt, sondern treffen denselben.
export function personalHouseholdId(userId: string): string {
  return `hh_${userId}`;
}

/** Legt den persönlichen Haushalt an, falls es ihn noch nicht gibt. */
export async function ensurePersonalHousehold(
  userId: string,
): Promise<HouseholdAccess> {
  const id = personalHouseholdId(userId);
  // `createMany` mit skipDuplicates wird zu INSERT … ON CONFLICT DO NOTHING:
  // atomar in der DB. Ein Prisma-`upsert` wäre das hier nicht (erst lesen,
  // dann schreiben) – zwei gleichzeitige Anfragen liefen in einen
  // Unique-Fehler. Der DB-Test „a brand-new user" hat genau das gezeigt.
  await prisma.household.createMany({
    data: [{ id, name: "Persönlich" }],
    skipDuplicates: true,
  });
  await prisma.membership.createMany({
    data: [{ userId, householdId: id, role: "OWNER" }],
    skipDuplicates: true,
  });
  const access = await requireMembership(userId, id, "VIEWER");
  if (!access) throw new Error("Persönlicher Haushalt fehlt nach dem Anlegen.");
  return access;
}

/**
 * Der Haushalt, den der Nutzer gerade sieht – einmal pro Anfrage ermittelt
 * (React `cache`, siehe getSessionUser).
 *
 * Bis zum Umschalter (Session 4) ist das der älteste Haushalt, in dem er
 * Mitglied ist – für alle bestehenden Nutzer ihr persönlicher. Hat ein Nutzer
 * noch keinen (frisch registriert), entsteht er hier.
 */
export const getActiveHousehold = cache(
  async (userId: string): Promise<HouseholdAccess> => {
    const membership = await prisma.membership.findFirst({
      where: { userId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        role: true,
        household: { select: { id: true, name: true, carryOver: true } },
      },
    });
    if (membership) return { ...membership.household, role: membership.role };
    return ensurePersonalHousehold(userId);
  },
);

/**
 * Löscht alle Haushalte, in denen `userId` das einzige Mitglied ist – samt
 * Monaten und Sparkonten (Cascade). Für „Konto löschen": Geteilte Haushalte
 * bleiben, nur die Mitgliedschaft verschwindet mit dem Nutzer.
 */
export async function deleteSoleHouseholds(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.household.deleteMany({
    where: {
      memberships: { some: { userId }, every: { userId } },
    },
  });
}
