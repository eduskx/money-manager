// Transaction search across all months, and the subscription list. Server
// only (Prisma). Callers pass a householdId they have verified.

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { periodRange, searchAmount, type SearchFilters } from "@/lib/search-filters";
import { detectSubscriptions, type Charge, type Subscription } from "@/lib/subscriptions";
import { loadMerchantNames } from "@/lib/merchant-names";
import { summarizeMerchant } from "@/lib/search-merchant";
import { displayName, merchantKey, merchantNameKey, transactionTitle, type MerchantNames } from "@/lib/transaction-rules";
import { toView, VIEW_SELECT, type TransactionView } from "@/lib/transactions";

/** Most rows one search shows; the summary says when there are more. */
export const SEARCH_LIMIT = 200;

export type SearchGroup = { year: number; month: number; sum: number; items: TransactionView[] };

export type SearchResult = {
  groups: SearchGroup[];
  /** Matches in total (may exceed the rows shown). */
  total: number;
  /** Net of the rows shown, EUR, ignored rows left out. */
  sum: number;
  /** Every result is this one merchant: the card above the list. */
  merchant: SearchMerchant | null;
};

/** The merchant card above the results (L4, Edu's pick A). */
export type SearchMerchant = {
  /** `merchantNameKey`, for renaming. */
  key: string;
  /** `merchantKey`, for the category rule; null when none is possible. */
  ruleKey: string | null;
  name: string;
  bankName: string;
  own: boolean;
  checked: boolean;
  /** All matches (may exceed the rows shown). */
  count: number;
  averageOut: number | null;
  mostlyIn: string | null;
  /** The rows shown: what "Auch die gefundenen umsortieren" moves. */
  transactionIds: string[];
};

/** Listed once: no bank half of a PayPal pair, no part of a split. */
const LISTED = { matchedToId: null, splitFromId: null } satisfies Prisma.TransactionWhereInput;

function categoryWhere(category: string): Prisma.TransactionWhereInput {
  const own: Prisma.TransactionWhereInput =
    category === "einnahme"
      ? { section: "INCOME" }
      : category === "ruecklage"
        ? { section: "RUECKLAGE" }
        : { section: "EXPENSE", column: { name: { equals: category, mode: "insensitive" } } };
  // A split original matches through any of its parts.
  return { OR: [own, { splitParts: { some: own } }] };
}

/**
 * Rows of a merchant key: every word of the key in the counterparty or the
 * purpose. Keys are normalized (no digits, umlauts folded), so this is a
 * close match, good enough to find a merchant by its own name.
 */
function merchantKeyWhere(key: string): Prisma.TransactionWhereInput {
  return {
    AND: key.split(" ").map((word) => ({
      OR: [
        { counterparty: { contains: word, mode: "insensitive" as const } },
        { purpose: { contains: word, mode: "insensitive" as const } },
      ],
    })),
  };
}

function textWhere(q: string, names: MerchantNames): Prisma.TransactionWhereInput {
  const contains = { contains: q, mode: "insensitive" } as const;
  const or: Prisma.TransactionWhereInput[] = [{ counterparty: contains }, { purpose: contains }, { bookingText: contains }];
  // "Domino's" finds the merchant the household named so.
  const wanted = q.toLocaleLowerCase("de-DE");
  for (const [key, name] of names) {
    if (name.toLocaleLowerCase("de-DE").includes(wanted)) or.push(merchantKeyWhere(key));
  }
  const amount = searchAmount(q);
  if (amount !== null) {
    const value = new Prisma.Decimal(amount);
    or.push({ amount: value }, { amount: value.neg() });
  }
  return { OR: or };
}

/** Transactions matching the filters, newest first, grouped by the month they count for. */
export async function searchTransactions(householdId: string, f: SearchFilters, today = new Date()): Promise<SearchResult> {
  const { from, to } = periodRange(f.period, today);
  const names = await loadMerchantNames(householdId);
  const and: Prisma.TransactionWhereInput[] = [];
  if (f.q) and.push(textWhere(f.q, names));
  if (f.category) and.push(categoryWhere(f.category));
  const where: Prisma.TransactionWhereInput = {
    householdId,
    ...LISTED,
    ...(f.type === "out" ? { amount: { lt: 0 } } : f.type === "in" ? { amount: { gt: 0 } } : {}),
    ...(from || to ? { bookingDate: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}),
    AND: and,
  };
  const [rows, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      take: SEARCH_LIMIT,
      select: { ...VIEW_SELECT, month: { select: { year: true, month: true } } },
    }),
    prisma.transaction.count({ where }),
  ]);

  const groups = new Map<string, SearchGroup & { cents: number }>();
  let sumCents = 0;
  for (const r of rows) {
    const year = r.month?.year ?? r.bookingDate.getUTCFullYear();
    const month = r.month?.month ?? r.bookingDate.getUTCMonth() + 1;
    const key = `${year}-${month}`;
    const group = groups.get(key) ?? { year, month, sum: 0, cents: 0, items: [] };
    const view = toView(r, names);
    group.items.push(view);
    if (!view.ignored && view.currency === "EUR") {
      const cents = Math.round(view.amount * 100);
      group.cents += cents;
      sumCents += cents;
    }
    groups.set(key, group);
  }
  const list = Array.from(groups.values())
    .sort((a, b) => b.year - a.year || b.month - a.month)
    .map(({ cents, ...g }) => ({ ...g, sum: cents / 100 }));
  // Only when every match is shown: a merchant found among the newest 200
  // may still hide others further back.
  const merchant = total <= rows.length ? await searchMerchant(householdId, rows, names, total) : null;
  return { groups: list, total, sum: sumCents / 100, merchant };
}

async function searchMerchant(
  householdId: string,
  rows: { id: string; counterparty: string | null; purpose: string | null; bookingText: string | null; amount: Prisma.Decimal; currency: string; ignored: boolean; section: string | null; column: { name: string } | null }[],
  names: MerchantNames,
  total: number,
): Promise<SearchMerchant | null> {
  const summary = summarizeMerchant(
    rows.map((r) => ({
      nameKey: merchantNameKey(r.counterparty, r.purpose),
      ruleKey: merchantKey(r.counterparty, r.purpose),
      amount: Number(r.amount),
      currency: r.currency,
      ignored: r.ignored,
      category: r.section === "EXPENSE" ? (r.column?.name ?? null) : null,
    })),
  );
  if (!summary) return null;
  const saved = await prisma.merchantName.findUnique({
    where: { householdId_key: { householdId, key: summary.key } },
    select: { name: true },
  });
  const bankName = transactionTitle(rows[0], new Map());
  const own = names.get(summary.key);
  return {
    ...summary,
    name: own ?? bankName,
    bankName,
    own: own !== undefined,
    checked: saved !== null,
    count: total,
    transactionIds: rows.map((r) => r.id),
  };
}

/** Category names for the search filter: every name the household's months use, once. */
export async function loadCategoryNames(householdId: string): Promise<string[]> {
  const rows = await prisma.expenseColumn.findMany({
    where: { month: { householdId, isTemplate: false } },
    distinct: ["name"],
    select: { name: true },
  });
  const byLower = new Map<string, string>();
  for (const r of rows) {
    const name = r.name.trim();
    if (name && !byLower.has(name.toLowerCase())) byLower.set(name.toLowerCase(), name);
  }
  return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b, "de"));
}

/** How far back the subscription detection looks (a yearly charge needs two). */
const SUBSCRIPTION_LOOKBACK_DAYS = 400;

/** Running subscriptions and contracts found in the household's outgoing payments. */
export async function loadSubscriptions(householdId: string, today = new Date()): Promise<Subscription[]> {
  const since = new Date(today.getTime() - SUBSCRIPTION_LOOKBACK_DAYS * 86_400_000);
  const [rows, names] = await Promise.all([
    prisma.transaction.findMany({
    where: {
      householdId,
      ...LISTED,
      currency: "EUR",
      amount: { lt: 0 },
      bookingDate: { gte: since },
      // Ignored rows are transfers and the like; a split original still is a charge.
      OR: [{ ignored: false }, { splitParts: { some: {} } }],
    },
    select: { counterparty: true, purpose: true, amount: true, bookingDate: true },
    }),
    loadMerchantNames(householdId),
  ]);
  const charges = rows.flatMap((r): Charge[] => {
    const key = merchantNameKey(r.counterparty, r.purpose);
    const name = (key ? names.get(key) : undefined) ?? displayName(r.counterparty, r.purpose);
    if (!key || !name) return [];
    return [{ key, name, date: r.bookingDate.toISOString().slice(0, 10), cents: -Math.round(Number(r.amount) * 100) }];
  });
  return detectSubscriptions(charges, today.toISOString().slice(0, 10));
}
