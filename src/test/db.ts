// Helpers for the integration tests (*.db.test.ts).

import { prisma } from "@/lib/prisma";

/** Empties every table. Users cascade to memberships, households to data. */
export async function resetDatabase(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "Household", "User", "RateLimit" RESTART IDENTITY CASCADE',
  );
}

/** FormData from a plain object – the shape server actions receive. */
export function form(values: Record<string, string | number>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, String(value));
  return data;
}
