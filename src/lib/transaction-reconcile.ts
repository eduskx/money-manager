// Database side of reconciliation (pure matching in reconcile.ts). Server
// only. Callers pass a householdId they have already authorized; nothing
// here reads or writes outside that household.

import {
  Prisma,
  TransactionKind,
  TransactionSource,
  type PrismaClient,
} from "@prisma/client";

import {
  findCrossSourceDuplicates,
  normalizeAccount,
  pairPaypal,
  PAYPAL_WINDOW,
  type AccountBooking,
} from "@/lib/reconcile";
import { merchantKey } from "@/lib/transaction-rules";

type Db = PrismaClient | Prisma.TransactionClient;

const DAY_MS = 86_400_000;

const toIso = (date: Date) => date.toISOString().slice(0, 10);
const toMinor = (amount: Prisma.Decimal | number | string) =>
  Math.round(Number(amount) * 100);

/** Sources that are the bank account itself, as opposed to PayPal or manual. */
const BANK_SOURCES = [
  TransactionSource.DKB_GIRO,
  TransactionSource.DKB_CARD,
  TransactionSource.BANK_SYNC,
];

/**
 * The CSV export and the bank sync describe the same giro account. A row
 * from one family is a duplicate if the other family already holds it.
 */
const OTHER_FAMILY: Partial<Record<TransactionSource, TransactionSource[]>> = {
  [TransactionSource.DKB_GIRO]: [TransactionSource.BANK_SYNC],
  [TransactionSource.BANK_SYNC]: [TransactionSource.DKB_GIRO],
};

/**
 * Drops incoming rows that the household already has from the other source
 * of the same account (DKB CSV vs. bank sync): their externalIds differ, so
 * the dedup key alone does not catch them. Returns the rows to insert and
 * how many were dropped.
 */
export async function dropCrossSourceDuplicates(
  db: Db,
  householdId: string,
  rows: Prisma.TransactionCreateManyInput[],
): Promise<{ rows: Prisma.TransactionCreateManyInput[]; dropped: number }> {
  const checkable = rows.flatMap((row, index) => {
    const other = OTHER_FAMILY[row.source];
    return other && row.account ? [{ row, index, other }] : [];
  });
  if (checkable.length === 0) return { rows, dropped: 0 };

  const otherSources = [...new Set(checkable.flatMap((c) => c.other))];
  const dates = checkable.map((c) => new Date(c.row.bookingDate).getTime());
  const from = new Date(Math.min(...dates) - DAY_MS);
  const to = new Date(Math.max(...dates) + DAY_MS);

  const [existingRows, coverageRows] = await Promise.all([
    db.transaction.findMany({
      where: {
        householdId,
        source: { in: otherSources },
        account: { not: null },
        bookingDate: { gte: from, lte: to },
      },
      select: { id: true, source: true, account: true, bookingDate: true, amount: true, currency: true },
    }),
    db.transaction.groupBy({
      by: ["source", "account"],
      where: { householdId, source: { in: otherSources }, account: { not: null } },
      _min: { bookingDate: true },
      _max: { bookingDate: true },
    }),
  ]);
  if (existingRows.length === 0) return { rows, dropped: 0 };

  const dropIndexes = new Set<number>();
  // One pass per incoming source, so CSV rows only meet synced rows and
  // the other way round.
  for (const source of new Set(checkable.map((c) => c.row.source))) {
    const other = OTHER_FAMILY[source] ?? [];
    const coverage = new Map<string, { from: string; to: string }>();
    for (const c of coverageRows) {
      if (!c.account || !other.includes(c.source) || !c._min.bookingDate || !c._max.bookingDate) continue;
      const key = normalizeAccount(c.account);
      const prev = coverage.get(key);
      const min = toIso(c._min.bookingDate);
      const max = toIso(c._max.bookingDate);
      coverage.set(key, {
        from: prev && prev.from < min ? prev.from : min,
        to: prev && prev.to > max ? prev.to : max,
      });
    }
    const incoming: AccountBooking[] = checkable
      .filter((c) => c.row.source === source)
      .map((c) => ({
        id: String(c.index),
        account: c.row.account as string,
        date: toIso(new Date(c.row.bookingDate)),
        amountMinor: toMinor(c.row.amount as Prisma.Decimal),
        currency: c.row.currency ?? "EUR",
      }));
    const existing: AccountBooking[] = existingRows
      .filter((e) => other.includes(e.source))
      .map((e) => ({
        id: e.id,
        account: e.account as string,
        date: toIso(e.bookingDate),
        amountMinor: toMinor(e.amount),
        currency: e.currency,
      }));
    for (const id of findCrossSourceDuplicates(incoming, existing, coverage)) {
      dropIndexes.add(Number(id));
    }
  }

  return {
    rows: rows.filter((_, index) => !dropIndexes.has(index)),
    dropped: dropIndexes.size,
  };
}

/** Same condition as INBOX_WHERE in transactions.ts, for a loaded row. */
function inInbox(t: {
  ignored: boolean;
  monthId: string | null;
  section: string | null;
  columnId: string | null;
}): boolean {
  return !t.ignored && (t.monthId === null || t.section === null || (t.section === "EXPENSE" && t.columnId === null));
}

/** Bank rows that paid or refunded through PayPal and are not paired yet. */
const UNPAIRED_PAYPAL_DEBIT = {
  source: { in: BANK_SOURCES },
  kind: TransactionKind.PAYMENT,
  currency: "EUR",
  matchedToId: null,
  // A split original counts through its parts; pairing it would count twice.
  splitParts: { none: {} },
  counterparty: { contains: "paypal", mode: "insensitive" },
} satisfies Prisma.TransactionWhereInput;

/**
 * Pairs the household's PayPal bank debits with their PayPal rows and takes
 * the bank half out of the actuals: it becomes ignored and points to its
 * PayPal row, which carries the real merchant and counts instead.
 *
 * When the bank row had been assigned and its PayPal payment still waits in
 * the inbox, the assignment moves over, so no decision is lost. Returns how
 * many bank rows got paired. Safe to run again at any time.
 */
export async function reconcilePaypal(db: Db, householdId: string): Promise<number> {
  const bankRows = await db.transaction.findMany({
    where: { householdId, ...UNPAIRED_PAYPAL_DEBIT },
    select: {
      id: true,
      bookingDate: true,
      amount: true,
      counterparty: true,
      purpose: true,
      ignored: true,
      monthId: true,
      section: true,
      columnId: true,
      ruleId: true,
    },
  });
  if (bankRows.length === 0) return 0;

  const times = bankRows.map((b) => b.bookingDate.getTime());
  const paypalRows = await db.transaction.findMany({
    where: {
      householdId,
      source: TransactionSource.PAYPAL,
      kind: { in: [TransactionKind.PAYMENT, TransactionKind.TRANSFER] },
      currency: "EUR",
      matchedFrom: { is: null },
      bookingDate: {
        gte: new Date(Math.min(...times) - PAYPAL_WINDOW.after * DAY_MS),
        lte: new Date(Math.max(...times) + PAYPAL_WINDOW.before * DAY_MS),
      },
    },
    select: {
      id: true,
      kind: true,
      bookingDate: true,
      amount: true,
      counterparty: true,
      purpose: true,
      ignored: true,
      monthId: true,
      section: true,
      columnId: true,
    },
  });
  if (paypalRows.length === 0) return 0;

  const pairs = pairPaypal(
    bankRows.map((b) => ({
      id: b.id,
      date: toIso(b.bookingDate),
      amountMinor: toMinor(b.amount),
      merchant: merchantKey(b.counterparty, b.purpose),
    })),
    paypalRows.map((p) => ({
      id: p.id,
      date: toIso(p.bookingDate),
      amountMinor: toMinor(p.amount),
      kind: p.kind === TransactionKind.TRANSFER ? "transfer" : "payment",
      merchant: merchantKey(p.counterparty, p.purpose),
    })),
  );

  const bankById = new Map(bankRows.map((b) => [b.id, b]));
  const paypalById = new Map(paypalRows.map((p) => [p.id, p]));
  let paired = 0;
  for (const { bankId, paypalId } of pairs) {
    const bank = bankById.get(bankId);
    const paypal = paypalById.get(paypalId);
    if (!bank || !paypal) continue;
    try {
      const res = await db.transaction.updateMany({
        // Re-check: nobody paired it in the meantime.
        where: { id: bank.id, householdId, matchedToId: null },
        data: {
          matchedToId: paypal.id,
          ignored: true,
          monthId: null,
          section: null,
          columnId: null,
          ruleId: null,
        },
      });
      if (res.count === 0) continue;
    } catch (error) {
      // A parallel run paired this PayPal row with another bank row.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
    paired++;

    // Keep a decision made on the bank row: hand it to the PayPal payment
    // if that still waits in the inbox. For a funding row, the payment is
    // the PayPal row of the same day with the opposite amount.
    const bankAssigned = !bank.ignored && bank.monthId !== null && bank.section !== null;
    const payment =
      paypal.kind === TransactionKind.PAYMENT
        ? paypal
        : paypalRows.find(
            (p) =>
              p.kind === TransactionKind.PAYMENT &&
              p.bookingDate.getTime() === paypal.bookingDate.getTime() &&
              toMinor(p.amount) === -toMinor(paypal.amount),
          );
    if (bankAssigned && payment && inInbox(payment)) {
      await db.transaction.updateMany({
        where: { id: payment.id, householdId, ignored: false },
        data: {
          monthId: bank.monthId,
          section: bank.section,
          columnId: bank.columnId,
          ruleId: bank.ruleId,
        },
      });
      // Not twice: the next pair of the same day must not take it again.
      payment.monthId = bank.monthId;
      payment.section = bank.section;
      payment.columnId = bank.columnId;
    }
  }
  return paired;
}
