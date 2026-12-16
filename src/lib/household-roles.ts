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
