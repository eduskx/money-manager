// What a household decided about "Abos & Verträge" (P6): detected merchants
// marked "Kein Abo" and subscriptions added by hand. Callers check the role;
// every write is scoped to the household id they pass.

import { Prisma, SubscriptionCadence } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type { Cadence, OwnSubscription } from "@/lib/subscriptions";

/** Abuse cap, never shown (like MAX_SAVINGS_ACCOUNTS). */
export const MAX_OWN_SUBSCRIPTIONS = 100;

export type SubscriptionChoices = { hiddenKeys: Set<string>; own: OwnSubscription[] };

const toCadence = (c: SubscriptionCadence): Cadence => (c === SubscriptionCadence.YEARLY ? "yearly" : "monthly");
const fromCadence = (c: Cadence): SubscriptionCadence =>
  c === "yearly" ? SubscriptionCadence.YEARLY : SubscriptionCadence.MONTHLY;

export async function loadSubscriptionChoices(householdId: string): Promise<SubscriptionChoices> {
  const [hidden, own] = await Promise.all([
    prisma.hiddenSubscription.findMany({ where: { householdId }, select: { key: true } }),
    prisma.ownSubscription.findMany({ where: { householdId }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    hiddenKeys: new Set(hidden.map((h) => h.key)),
    own: own.map((o) => ({
      id: o.id,
      name: o.name,
      cadence: toCadence(o.cadence),
      cents: Math.round(Number(o.amount) * 100),
      anchor: o.anchorDate.toISOString().slice(0, 10),
      merchantKey: o.merchantKey,
    })),
  };
}

/** "Kein Abo": hide a detected merchant. Idempotent. */
export async function hideSubscription(householdId: string, key: string): Promise<void> {
  await prisma.hiddenSubscription.createMany({ data: [{ householdId, key }], skipDuplicates: true });
}

/** Undo "Kein Abo". */
export async function unhideSubscription(householdId: string, key: string): Promise<void> {
  await prisma.hiddenSubscription.deleteMany({ where: { householdId, key } });
}

export type OwnSubscriptionInput = {
  name: string;
  cents: number;
  cadence: Cadence;
  /** `YYYY-MM-DD`. */
  anchor: string;
  merchantKey?: string | null;
};

function data(input: OwnSubscriptionInput) {
  return {
    name: input.name,
    amount: new Prisma.Decimal(input.cents).div(100),
    cadence: fromCadence(input.cadence),
    anchorDate: new Date(`${input.anchor}T00:00:00Z`),
    merchantKey: input.merchantKey ?? null,
  };
}

/** Adds an own subscription; null once the household reached the cap. */
export async function addOwnSubscription(householdId: string, input: OwnSubscriptionInput): Promise<string | null> {
  const count = await prisma.ownSubscription.count({ where: { householdId } });
  if (count >= MAX_OWN_SUBSCRIPTIONS) return null;
  const row = await prisma.ownSubscription.create({ data: { householdId, ...data(input) }, select: { id: true } });
  return row.id;
}

/** Changes an own subscription of this household. */
export async function updateOwnSubscription(householdId: string, id: string, input: OwnSubscriptionInput): Promise<boolean> {
  const { count } = await prisma.ownSubscription.updateMany({ where: { id, householdId }, data: data(input) });
  return count > 0;
}

/** Deletes an own subscription of this household. */
export async function deleteOwnSubscription(householdId: string, id: string): Promise<boolean> {
  const { count } = await prisma.ownSubscription.deleteMany({ where: { id, householdId } });
  return count > 0;
}
