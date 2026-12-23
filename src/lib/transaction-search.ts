// Transaction search across all months, and the subscription list. Server
// only (Prisma). Callers pass a householdId they have verified.

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { searchAmount, type MonthRange, type SearchFilters } from "@/lib/search-filters";
import {
  applySubscriptionChoices,
  detectSubscriptions,
  excludedMerchants,
  isRentText,
  type Charge,
  type Subscription,
  type SubscriptionList,
} from "@/lib/subscriptions";
import { loadSubscriptionChoices } from "@/lib/subscription-choices";
import { loadMerchantNames } from "@/lib/merchant-names";
import { NOT_OWN_ACCOUNT } from "@/lib/transaction-inbox";
import { summarizeMerchant } from "@/lib/search-merchant";
import { displayName, merchantKey, merchantNameKey, transactionTitle, type MerchantNames } from "@/lib/transaction-rules";
import { toView, VIEW_SELECT, type TransactionView } from "@/lib/transactions";
import type { SectionLabels } from "@/lib/section-labels";
import { loadSectionLabels } from "@/lib/section-labels-db";

/** Most rows one search shows; the summary says when there are more. */
export const SEARCH_LIMIT = 200;

export type SearchGroup = { year: number; month: number; sum: number; items: TransactionView[] };

export type SearchResult = {
  groups: SearchGroup[];
  /** Matches in total (may exceed the rows shown). */
  total: number;
  /** Net of every match (also those beyond the limit), EUR, ignored rows left out. */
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

function placeWhere(category: string): Prisma.TransactionWhereInput {
  return category === "einnahme"
    ? { section: "INCOME" }
    : category === "ruecklage"
      ? { section: "RUECKLAGE" }
      : { section: "EXPENSE", column: { name: { equals: category, mode: "insensitive" } } };
}

function categoryWhere(category: string): Prisma.TransactionWhereInput {
  const own = placeWhere(category);
  // A split original matches through any of its parts.
  return { OR: [own, { splitParts: { some: own } }] };
}

/**
 * Rows that count for one of these months, the same month `groupByMonth`
 * lists them under: the assigned month, else (inbox, ignored) the booking day's.
 */
function monthsWhere({ from, to }: MonthRange): Prisma.TransactionWhereInput {
  return {
    OR: [
      {
        month: {
          AND: [
            { OR: [{ year: { gt: from.year } }, { year: from.year, month: { gte: from.month } }] },
            { OR: [{ year: { lt: to.year } }, { year: to.year, month: { lte: to.month } }] },
          ],
        },
      },
      {
        monthId: null,
        bookingDate: {
          gte: new Date(Date.UTC(from.year, from.month - 1, 1)),
          lt: new Date(Date.UTC(to.year, to.month, 1)),
        },
      },
    ],
  };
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
  const or: Prisma.TransactionWhereInput[] = [
    { customTitle: contains },
    { counterparty: contains },
    { purpose: contains },
    { bookingText: contains },
  ];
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

type GroupRow = Prisma.TransactionGetPayload<{ select: typeof VIEW_SELECT }> & {
  month: { year: number | null; month: number | null } | null;
};

/** Rows (newest first) grouped by the month they count for, with net sums (EUR, ignored left out). */
function groupByMonth(rows: readonly GroupRow[], names: MerchantNames, sections: SectionLabels): { groups: SearchGroup[]; sum: number } {
  const groups = new Map<string, SearchGroup & { cents: number }>();
  let sumCents = 0;
  for (const r of rows) {
    const { year, month } = countingMonth(r);
    const key = `${year}-${month}`;
    const group = groups.get(key) ?? { year, month, sum: 0, cents: 0, items: [] };
    const view = toView(r, names, sections);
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
  return { groups: list, sum: sumCents / 100 };
}

/**
 * The bookings a filter lists. Own savings accounts (listed under Sparen)
 * only turn up when a text asks for them.
 */
function filterWhere(householdId: string, f: SearchFilters, names: MerchantNames): Prisma.TransactionWhereInput {
  return {
    householdId,
    ...LISTED,
    ...(f.type === "out" ? { amount: { lt: 0 } } : f.type === "in" ? { amount: { gt: 0 } } : {}),
    AND: [
      f.q ? textWhere(f.q, names) : NOT_OWN_ACCOUNT,
      ...(f.category ? [categoryWhere(f.category)] : []),
      ...(f.months ? [monthsWhere(f.months)] : []),
    ],
  };
}

/** How many bookings a filter without text lists ("Alle 23 Umsätze"). */
export async function countTransactions(householdId: string, f: Omit<SearchFilters, "q">): Promise<number> {
  return prisma.transaction.count({ where: filterWhere(householdId, { ...f, q: "" }, new Map()) });
}

type Dated = { bookingDate: Date; month: { year: number | null; month: number | null } | null };

function countingMonth(r: Dated): { year: number; month: number } {
  return {
    year: r.month?.year ?? r.bookingDate.getUTCFullYear(),
    month: r.month?.month ?? r.bookingDate.getUTCMonth() + 1,
  };
}

/**
 * Net cents of every match, in total and per month, so a list cut at
 * `SEARCH_LIMIT` still shows true sums. A split original counts through its
 * parts (it is ignored itself), under the month it is listed in, and with a
 * category filter only through the parts of that category.
 */
async function sumMatches(where: Prisma.TransactionWhereInput, category: string | null) {
  const dated = { bookingDate: true, month: { select: { year: true, month: true } } } as const;
  const rows = await prisma.transaction.findMany({
    where: {
      currency: "EUR",
      ignored: false,
      OR: [where, { splitFrom: where, ...(category ? { AND: [placeWhere(category)] } : {}) }],
    },
    select: { amount: true, ...dated, splitFrom: { select: dated } },
  });
  const byMonth = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    const { year, month } = countingMonth(r.splitFrom ?? r);
    const cents = Math.round(Number(r.amount) * 100);
    total += cents;
    byMonth.set(`${year}-${month}`, (byMonth.get(`${year}-${month}`) ?? 0) + cents);
  }
  return { total, byMonth };
}

/** Bookings matching the filters, newest first, grouped by the month they count for. */
export async function searchTransactions(householdId: string, f: SearchFilters): Promise<SearchResult> {
  const [names, sections] = await Promise.all([loadMerchantNames(householdId), loadSectionLabels(householdId)]);
  const where = filterWhere(householdId, f, names);
  const [rows, total, sums] = await Promise.all([
    prisma.transaction.findMany({
      where,
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      take: SEARCH_LIMIT,
      select: { ...VIEW_SELECT, month: { select: { year: true, month: true } } },
    }),
    prisma.transaction.count({ where }),
    sumMatches(where, f.category),
  ]);

  const groups = groupByMonth(rows, names, sections).groups.map((g) => ({
    ...g,
    sum: (sums.byMonth.get(`${g.year}-${g.month}`) ?? 0) / 100,
  }));
  // Only for a text search, and only when every match is shown: a merchant
  // found among the newest 200 may still hide others further back.
  const merchant = f.q && total <= rows.length ? await searchMerchant(householdId, rows, names, total) : null;
  return { groups, total, sum: sums.total / 100, merchant };
}

async function searchMerchant(
  householdId: string,
  rows: { id: string; counterparty: string | null; purpose: string | null; bookingText: string | null; amount: Prisma.Decimal; currency: string; ignored: boolean; section: string | null; column: { name: string } | null }[],
  names: MerchantNames,
  total: number,
  minRows?: number,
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
    minRows,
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

/** Every booking of one merchant plus its summary: the merchant detail (S5). */
export type MerchantBookings = SearchResult & { merchant: SearchMerchant };

/**
 * Every listed booking of one merchant (`merchantNameKey` = `key`, exact),
 * newest first, at most `SEARCH_LIMIT`, grouped like the search. Same rows
 * the Händlernamen list counts (no savings account bookings). Null when the
 * household has no booking of this merchant.
 */
export async function loadMerchantBookings(householdId: string, key: string): Promise<MerchantBookings | null> {
  const [names, sections] = await Promise.all([loadMerchantNames(householdId), loadSectionLabels(householdId)]);
  // The key's words narrow it down in the DB; the exact key decides in JS.
  const candidates = await prisma.transaction.findMany({
    where: { householdId, ...LISTED, AND: [NOT_OWN_ACCOUNT, merchantKeyWhere(key)] },
    orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
    select: { ...VIEW_SELECT, month: { select: { year: true, month: true } } },
  });
  const own = candidates.filter((r) => merchantNameKey(r.counterparty, r.purpose) === key);
  if (own.length === 0) return null;
  const rows = own.slice(0, SEARCH_LIMIT);
  const { groups, sum } = groupByMonth(rows, names, sections);
  const merchant = await searchMerchant(householdId, rows, names, own.length, 1);
  if (!merchant) return null;
  return { groups, total: own.length, sum, merchant };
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

/**
 * "Abos & Verträge": running subscriptions found in the household's outgoing
 * payments, with the household's choices applied ("Kein Abo", own ones).
 * Merchants paying rent or an installment entry never count.
 */
export async function loadSubscriptionList(householdId: string, today = new Date()): Promise<SubscriptionList> {
  const since = new Date(today.getTime() - SUBSCRIPTION_LOOKBACK_DAYS * 86_400_000);
  const [rows, names, choices] = await Promise.all([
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
      select: {
        counterparty: true,
        purpose: true,
        amount: true,
        bookingDate: true,
        entry: { select: { label: true, installmentCount: true } },
      },
    }),
    loadMerchantNames(householdId),
    loadSubscriptionChoices(householdId),
  ]);
  const charges = rows.flatMap((r): Charge[] => {
    const key = merchantNameKey(r.counterparty, r.purpose);
    const name = (key ? names.get(key) : undefined) ?? displayName(r.counterparty, r.purpose);
    if (!key || !name) return [];
    const excluded =
      isRentText(r.purpose) || isRentText(r.entry?.label)
        ? "rent"
        : r.entry?.installmentCount != null
          ? "installment"
          : undefined;
    return [
      {
        key,
        name,
        date: r.bookingDate.toISOString().slice(0, 10),
        cents: -Math.round(Number(r.amount) * 100),
        ...(excluded ? { excluded } : {}),
      },
    ];
  });
  const day = today.toISOString().slice(0, 10);
  return applySubscriptionChoices(
    detectSubscriptions(charges, day),
    choices.own,
    choices.hiddenKeys,
    day,
    excludedMerchants(charges),
  );
}

/** The subscriptions that count (the list without hidden ones). */
export async function loadSubscriptions(householdId: string, today = new Date()): Promise<Subscription[]> {
  return (await loadSubscriptionList(householdId, today)).shown;
}
