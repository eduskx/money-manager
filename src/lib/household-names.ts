// What a household is called on screen. Pure, no Prisma, so it is easy to test.

import type { HouseholdRole } from "@prisma/client";

/** Stored name of every personal household until somebody renames it. */
export const PERSONAL_NAME = "Persönlich";

// Feste IDs für den persönlichen Haushalt – dieselben, die die Migration
// vergeben hat. Dadurch ist das Anlegen idempotent: Zwei gleichzeitige
// Anfragen erzeugen keinen zweiten Haushalt, sondern treffen denselben.
export function personalHouseholdId(userId: string): string {
  return `hh_${userId}`;
}

type Member = { userId: string; name: string | null; role: HouseholdRole };

/**
 * The name `viewerId` sees (null = somebody who is not a member yet).
 *
 * Everybody has a household called "Persönlich", so a shared one would appear
 * twice in the other member's list. Only the person it was made for sees that
 * name, everybody else "Haushalt von ‹Name›" (Edu's pick A, 2026-12-23). A
 * name somebody chose is the same for all. `members` come oldest first.
 */
export function householdDisplayName(
  household: { id: string; name: string },
  members: Member[],
  viewerId: string | null,
): string {
  if (household.name !== PERSONAL_NAME) return household.name;
  if (viewerId && household.id === personalHouseholdId(viewerId)) return household.name;

  // The person it was made for may have left; then the owner lends the name.
  const namesake =
    members.find((m) => household.id === personalHouseholdId(m.userId)) ??
    members.find((m) => m.role === "OWNER");
  const name = namesake?.name?.trim();
  return name ? `Haushalt von ${name}` : "Geteilter Haushalt";
}
