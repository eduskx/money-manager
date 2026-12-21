// Rollen im Haushalt – reine Logik ohne Prisma-Client, damit sie sich ohne
// Datenbank testen lässt (siehe household-roles.test.ts).

import type { HouseholdRole } from "@prisma/client";

// Rangfolge: Ein höherer Rang darf alles, was ein niedrigerer darf.
const RANK: Record<HouseholdRole, number> = {
  VIEWER: 0,
  EDITOR: 1,
  OWNER: 2,
};

/** true, wenn `role` mindestens so viel darf wie `min`. */
export function hasRole(role: HouseholdRole, min: HouseholdRole): boolean {
  return RANK[role] >= RANK[min];
}

/** Alle Rollen, die mindestens `min` dürfen – für Prisma-`in`-Filter. */
export function rolesAtLeast(min: HouseholdRole): HouseholdRole[] {
  return (Object.keys(RANK) as HouseholdRole[]).filter((r) => hasRole(r, min));
}

/** German label for a role, as the UI shows it ("du bist Inhaber"). */
export const ROLE_LABEL: Record<HouseholdRole, string> = {
  OWNER: "Inhaber",
  EDITOR: "Bearbeiter",
  VIEWER: "Betrachter",
};

/** One line on what a role may do, for the invite and member screens. */
export const ROLE_HINT: Record<HouseholdRole, string> = {
  OWNER: "Darf alles, auch Mitglieder verwalten",
  EDITOR: "Darf Monate, Monatsgrundlage und Sparkonten ändern",
  VIEWER: "Sieht alles, ändert nichts",
};

/** The same, said to the invited person. */
export const ROLE_INVITE: Record<HouseholdRole, string> = {
  OWNER: "Als Inhaber kannst du alles, auch Mitglieder verwalten.",
  EDITOR: "Als Bearbeiter kannst du Monate, Monatsgrundlage und Sparkonten ändern.",
  VIEWER: "Als Betrachter kannst du alles ansehen, aber nichts ändern.",
};

/** Roles an invite may grant. OWNER is only ever handed over by an owner. */
export const INVITABLE_ROLES = ["EDITOR", "VIEWER"] as const satisfies readonly HouseholdRole[];
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export function isInvitableRole(value: unknown): value is InvitableRole {
  return (INVITABLE_ROLES as readonly unknown[]).includes(value);
}

export function isHouseholdRole(value: unknown): value is HouseholdRole {
  return typeof value === "string" && value in RANK;
}

type Candidate = { id: string; role: HouseholdRole; createdAt: Date };

/**
 * Who takes over when a household is left without an OWNER (the last owner
 * left or deleted the account). Decided with Edu: the longest-standing member
 * with the highest remaining role, so EDITOR before VIEWER, then by join date.
 * Returns null if an OWNER is still there or nobody is left.
 */
export function pickSuccessor(members: Candidate[]): Candidate | null {
  if (members.length === 0 || members.some((m) => m.role === "OWNER")) return null;
  return [...members].sort(
    (a, b) =>
      RANK[b.role] - RANK[a.role] ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  )[0];
}
