// The household's own merchant names ("Rewe" instead of "REWE SAGT DANKE
// 4711"). Display only: rules, matching and the stored bank data keep the
// original text. Pure helpers live in transaction-rules.ts. Callers pass a
// householdId they have verified.

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { NOT_OWN_ACCOUNT } from "@/lib/transaction-inbox";
import {
  cleanMerchantName,
  merchantNameKey,
  transactionTitle,
  type MerchantNames,
} from "@/lib/transaction-rules";

/** Own merchant names of a household, by `merchantNameKey`. */
export async function loadMerchantNames(
  householdId: string,
  /** Inside a transaction pass its client: production has one connection only. */
  db: Prisma.TransactionClient = prisma,
): Promise<MerchantNames> {
  const rows = await db.merchantName.findMany({
    where: { householdId, name: { not: null } },
    select: { key: true, name: true },
  });
  return new Map(rows.flatMap((r) => (r.name === null ? [] : [[r.key, r.name] as const])));
}

/** Merchants with an own name ("Passt so" ones keep the bank's name). */
export async function countMerchantNames(householdId: string): Promise<number> {
  return prisma.merchantName.count({ where: { householdId, name: { not: null } } });
}

/** One merchant on the "Händlernamen" page. */
export type MerchantView = {
  key: string;
  /** The name the app shows: the own one, else the bank's. */
  name: string;
  /** The bank's name, as on the newest booking. */
  bankName: string;
  own: boolean;
  /** Checked: an own name, or "Passt so" (the bank's name is fine). */
  checked: boolean;
  /** Bookings of this merchant in the Umsätze lists. */
  count: number;
  /** Of those, the bookings that count for the selected month. */
  monthCount: number;
};

/**
 * Every merchant of the household's listed transactions (no bank half of a
 * PayPal pair, no split part, no savings account booking). The page orders
 * them with `groupMerchants`.
 */
export async function loadMerchants(
  householdId: string,
  /** The month for `monthCount`; null leaves it 0 (lookups by key). */
  selected: { year: number; month: number } | null = null,
): Promise<MerchantView[]> {
  const [rows, saved] = await Promise.all([
    prisma.transaction.findMany({
      where: { householdId, matchedToId: null, splitFromId: null, AND: [NOT_OWN_ACCOUNT] },
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      select: {
        counterparty: true,
        purpose: true,
        bookingText: true,
        bookingDate: true,
        month: { select: { year: true, month: true } },
      },
    }),
    prisma.merchantName.findMany({ where: { householdId }, select: { key: true, name: true } }),
  ]);
  const names = new Map(saved.map((r) => [r.key, r.name]));
  const byKey = new Map<string, MerchantView>();
  for (const r of rows) {
    const key = merchantNameKey(r.counterparty, r.purpose);
    if (!key) continue;
    // The month a booking counts for: its assigned month, else its booking
    // month (same rule as the search and the merchant page).
    const year = r.month?.year ?? r.bookingDate.getUTCFullYear();
    const month = r.month?.month ?? r.bookingDate.getUTCMonth() + 1;
    const inMonth = selected && year === selected.year && month === selected.month ? 1 : 0;
    const known = byKey.get(key);
    if (known) {
      known.count += 1;
      known.monthCount += inMonth;
      continue;
    }
    const own = names.get(key) ?? undefined;
    const bankName = transactionTitle(r, new Map());
    byKey.set(key, {
      key,
      name: own ?? bankName,
      bankName,
      own: own !== undefined,
      checked: names.has(key),
      count: 1,
      monthCount: inMonth,
    });
  }
  return Array.from(byKey.values());
}

export type RenameResult = { ok: true; name: string; own: boolean } | { ok: false };

/**
 * Names a merchant of the household, for every booking of it, also future
 * ones. An empty name, or the bank's own name, removes the own name again.
 * Only keys of the household's own bookings are accepted.
 */
export async function renameMerchant(householdId: string, key: string, input: string): Promise<RenameResult> {
  const merchant = (await loadMerchants(householdId)).find((m) => m.key === key);
  if (!merchant) return { ok: false };

  const name = cleanMerchantName(input);
  if (input.trim().length > 0 && name === null) return { ok: false };

  if (name === null || name === merchant.bankName) {
    await prisma.merchantName.deleteMany({ where: { householdId, key } });
    return { ok: true, name: merchant.bankName, own: false };
  }
  await prisma.merchantName.upsert({
    where: { householdId_key: { householdId, key } },
    create: { householdId, key, name },
    update: { name },
  });
  return { ok: true, name, own: true };
}

/**
 * "Passt so" (L4, Edu's pick B): the bank's name is fine, the merchant counts
 * as checked. Drops an own name. Only keys of the household's own bookings.
 */
export async function keepMerchantName(householdId: string, key: string): Promise<boolean> {
  const merchant = (await loadMerchants(householdId)).find((m) => m.key === key);
  if (!merchant) return false;
  await prisma.merchantName.upsert({
    where: { householdId_key: { householdId, key } },
    create: { householdId, key, name: null },
    update: { name: null },
  });
  return true;
}

/**
 * "Passt so" for several merchants at once (selection on the Händlernamen
 * page). Unknown keys are skipped; a merchant that already has a row (own
 * name or checked) keeps it. Returns how many were newly checked.
 */
export async function keepMerchantNames(householdId: string, keys: readonly string[]): Promise<number> {
  const known = new Set((await loadMerchants(householdId)).map((m) => m.key));
  const data = Array.from(new Set(keys))
    .filter((key) => known.has(key))
    .map((key) => ({ householdId, key, name: null }));
  if (data.length === 0) return 0;
  const { count } = await prisma.merchantName.createMany({ data, skipDuplicates: true });
  return count;
}
