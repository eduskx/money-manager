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
import type { SectionLabelFields } from "@/lib/section-labels";
import { householdDisplayName, PERSONAL_NAME, personalHouseholdId } from "@/lib/household-names";
import { hasRole, pickSuccessor, rolesAtLeast } from "@/lib/household-roles";
import {
  hashInviteToken,
  inviteState,
  isPlausibleToken,
  type InviteState,
} from "@/lib/invites";

/** Prisma-Filter: Haushalte, in denen `userId` mindestens `minRole` hat. */
export function memberOf(
  userId: string,
  minRole: HouseholdRole,
): Prisma.HouseholdWhereInput {
  return {
    memberships: { some: { userId, role: { in: rolesAtLeast(minRole) } } },
  };
}

const HOUSEHOLD_ACCESS_SELECT = {
  id: true,
  name: true,
  carryOver: true,
  autoMonthUntil: true,
  incomeName: true,
  incomeEmoji: true,
  reserveName: true,
  reserveEmoji: true,
  installmentEmoji: true,
} satisfies Prisma.HouseholdSelect;

export type HouseholdAccess = SectionLabelFields & {
  /** Own emoji of the Raten row, null = the standard one. */
  installmentEmoji: string | null;
  id: string;
  /** As stored. On screen use householdDisplayName (household-names.ts). */
  name: string;
  carryOver: boolean;
  /** Months up to this one (yyyymm) are not filled automatically, see month-autofill.ts. */
  autoMonthUntil: number | null;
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
      household: { select: HOUSEHOLD_ACCESS_SELECT },
    },
  });
  if (!membership || !hasRole(membership.role, minRole)) return null;
  return { ...membership.household, role: membership.role };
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
    data: [{ id, name: PERSONAL_NAME }],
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
 * Das ist `User.activeHouseholdId` (der Umschalter), aber NUR, wenn der
 * Nutzer dort noch Mitglied ist: Die Spalte allein ist kein Recht. Fehlt sie
 * oder ist die Mitgliedschaft weg, gilt der älteste Haushalt. Hat ein Nutzer
 * noch keinen (frisch registriert), entsteht sein persönlicher hier.
 *
 * Eine Abfrage: Nutzer samt Mitgliedschaften. Mehr als eine Handvoll
 * Haushalte hat niemand (MAX_HOUSEHOLDS), die Auswahl im Speicher ist billig.
 */
export const getActiveHousehold = cache(
  async (userId: string): Promise<HouseholdAccess> => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        activeHouseholdId: true,
        memberships: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            role: true,
            household: { select: HOUSEHOLD_ACCESS_SELECT },
          },
        },
      },
    });
    const memberships = user?.memberships ?? [];
    const membership =
      memberships.find((m) => m.household.id === user?.activeHouseholdId) ??
      memberships[0];
    if (membership) return { ...membership.household, role: membership.role };
    return ensurePersonalHousehold(userId);
  },
);

export type HouseholdSummary = {
  id: string;
  /** What this user sees, see householdDisplayName. */
  name: string;
  role: HouseholdRole;
  /** Initials of the members, oldest first, at most three (avatar stack). */
  initials: string[];
  memberCount: number;
};

/** Alle Haushalte des Nutzers für den Umschalter, ältester zuerst. */
export async function listHouseholds(userId: string): Promise<HouseholdSummary[]> {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      role: true,
      household: {
        select: {
          id: true,
          name: true,
          memberships: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { userId: true, role: true, user: { select: { name: true, email: true } } },
          },
        },
      },
    },
  });
  return memberships.map(({ role, household }) => ({
    id: household.id,
    name: householdDisplayName(
      household,
      household.memberships.map((m) => ({ userId: m.userId, name: m.user.name, role: m.role })),
      userId,
    ),
    role,
    initials: household.memberships
      .slice(0, 3)
      .map((m) => initialOf(m.user.name, m.user.email)),
    memberCount: household.memberships.length,
  }));
}

/** First letter of the display name (or e-mail), upper-cased, for avatars. */
export function initialOf(name: string | null, email: string): string {
  const source = name?.trim() || email;
  return (Array.from(source)[0] ?? "?").toLocaleUpperCase("de-DE");
}

/**
 * Sperrt die Haushaltszeile bis zum Ende der Transaktion (SELECT … FOR
 * UPDATE). Alle Änderungen an Mitgliedschaften laufen dahinter an: So können
 * zwei Owner sich nicht gleichzeitig gegenseitig herabstufen und den
 * Haushalt ohne Owner zurücklassen – der zweite sieht das Ergebnis des ersten.
 */
export async function lockHousehold(
  tx: Prisma.TransactionClient,
  householdId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Household" WHERE id = ${householdId} FOR UPDATE`;
}

/**
 * Hat ein Haushalt keinen Owner mehr (der letzte ist ausgetreten oder hat
 * sein Konto gelöscht), wird das dienstälteste Mitglied Owner – Editor vor
 * Viewer (pickSuccessor, mit Edu entschieden). Gibt die neue Owner-
 * Mitgliedschaft zurück oder null, wenn nichts zu tun war.
 */
export async function handOverOwnership(
  tx: Prisma.TransactionClient,
  householdId: string,
): Promise<string | null> {
  const members = await tx.membership.findMany({
    where: { householdId },
    select: { id: true, role: true, createdAt: true },
  });
  const successor = pickSuccessor(members);
  if (!successor) return null;
  await tx.membership.update({
    where: { id: successor.id },
    data: { role: "OWNER" },
  });
  return successor.id;
}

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

export type HouseholdMember = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  initial: string;
  role: HouseholdRole;
};

export type OpenInvite = { id: string; role: HouseholdRole; expiresAt: Date };

/**
 * Mitglieder und offene Einladungen eines Haushalts für die Verwaltungsseite.
 * Erwartet eine vorher geprüfte Mitgliedschaft (getActiveHousehold); die
 * Einladungen bekommt nur, wer sie auch verwalten darf (Owner).
 */
export async function loadHouseholdDetails(
  householdId: string,
  includeInvites: boolean,
): Promise<{ members: HouseholdMember[]; invites: OpenInvite[] }> {
  const [memberships, invites] = await Promise.all([
    prisma.membership.findMany({
      where: { householdId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        role: true,
        user: { select: { id: true, name: true, email: true, isGuest: true } },
      },
    }),
    includeInvites
      ? prisma.householdInvite.findMany({
          where: {
            householdId,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: "desc" },
          select: { id: true, role: true, expiresAt: true },
        })
      : Promise.resolve([]),
  ]);

  return {
    members: memberships.map((m) => ({
      membershipId: m.id,
      userId: m.user.id,
      // A guest's e-mail is a random placeholder, never worth showing.
      name: m.user.name?.trim() || (m.user.isGuest ? "Gast" : m.user.email),
      email: m.user.isGuest ? "" : m.user.email,
      initial: initialOf(m.user.name, m.user.email),
      role: m.role,
    })),
    invites,
  };
}

export type InvitePreview = {
  householdName: string;
  inviterName: string | null;
  role: HouseholdRole;
  state: InviteState;
};

/**
 * Was die Einladungsseite zeigt, bevor jemand annimmt. Wer den Token hat,
 * darf Haushaltsname, Einladenden und Rolle sehen – mehr nicht.
 */
export async function loadInvitePreview(token: string): Promise<InvitePreview | null> {
  if (!isPlausibleToken(token)) return null;
  const invite = await prisma.householdInvite.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    select: {
      role: true,
      acceptedAt: true,
      revokedAt: true,
      expiresAt: true,
      household: {
        select: {
          id: true,
          name: true,
          memberships: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { userId: true, role: true, user: { select: { name: true } } },
          },
        },
      },
      createdBy: { select: { name: true } },
    },
  });
  if (!invite) return null;
  return {
    householdName: householdDisplayName(
      invite.household,
      invite.household.memberships.map((m) => ({ userId: m.userId, name: m.user.name, role: m.role })),
      null,
    ),
    inviterName: invite.createdBy?.name?.trim() || null,
    role: invite.role,
    state: inviteState(invite),
  };
}
