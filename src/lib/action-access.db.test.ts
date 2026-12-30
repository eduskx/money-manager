// Attack test: can someone reach a household through the ids of its rows?
//
// Server actions are public endpoints, and ids can be edited by hand. Each
// case calls one action with real ids of the victim's household, as a
// stranger and as a viewer, and then compares EVERY row of the victim's
// household with the state before. The last block runs the same calls as an
// editor: they must change something, or the case would prove nothing.
//
// household.db.test.ts covers the basic budget and savings actions; this file
// covers the ones added later. A new action that takes an id gets a line here.

import { Prisma } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/auth", () => ({
  auth: async () => (session.userId ? { user: { id: session.userId } } : null),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() }),
  headers: async () => new Headers(),
}));

import {
  deleteCustomBlock,
  deleteTagesgeldEntry,
  renameTagesgeldBlock,
  setCarryOverride,
  setColumnEmoji,
  setEntryDueDay,
  setEntryMarkedPaid,
  setEntryRecurrence,
} from "@/lib/actions";
import { disconnectBank, setBankAccountRole } from "@/lib/bank/actions";
import { deleteManualBooking, loadBookingDetail } from "@/lib/booking-detail-actions";
import { removeRule } from "@/lib/category-rule-actions";
import {
  assignBookingsTo,
  clearColumnEntries,
  loadAssignableBookings,
  loadCategoryLinks,
  loadColumnTransactions,
  loadTargetTransactions,
  renameTransaction,
  takeOutTransaction,
} from "@/lib/category-transaction-actions";
import { reorderColumns } from "@/lib/column-order-actions";
import {
  linkBookings,
  loadEntryLinkPicker,
  setEntryAutoRecognition,
  unlinkEntryBooking,
} from "@/lib/entry-link-actions";
import { undoDelete } from "@/lib/entry-undo-actions";
import { loadColumnInsights } from "@/lib/estimate-actions";
import { closeAutofillNote } from "@/lib/month-autofill-actions";
import { createPlanFromBooking } from "@/lib/plan-from-booking-actions";
import { prisma } from "@/lib/prisma";
import {
  addSavingsMovement,
  confirmBudgetDeposit,
  setReserveAccount,
  updateSavingsMovement,
} from "@/lib/savings-actions";
import { assignTransaction, splitTransaction, unassignTransaction } from "@/lib/transaction-actions";
import { form, resetDatabase } from "@/test/db";

const EMAILS = ["owner", "editor", "viewer", "stranger"].map((n) => `${n}@example.invalid`);

async function seed() {
  const [owner, editor, viewer, stranger] = await Promise.all(
    EMAILS.map((email) => prisma.user.create({ data: { email, name: email, passwordHash: "x" } })),
  );
  const { id: householdId } = await prisma.household.create({
    data: {
      name: "Opfer",
      memberships: {
        create: [
          { userId: owner.id, role: "OWNER" },
          { userId: editor.id, role: "EDITOR" },
          { userId: viewer.id, role: "VIEWER" },
        ],
      },
    },
  });
  const month = await prisma.month.create({
    data: { householdId, year: 2026, month: 12, autoFilled: true },
  });
  const [column, second] = await Promise.all(
    ["Fixkosten", "Luxus"].map((name, position) =>
      prisma.expenseColumn.create({ data: { monthId: month.id, name, position } }),
    ),
  );
  const account = await prisma.savingsAccount.create({ data: { householdId, name: "Tagesgeld" } });
  const reserveData = { monthId: month.id, section: "RUECKLAGE" as const, amount: 50, label: "Rücklage" };
  const [entry, linkedEntry, reserve, openReserve] = await Promise.all([
    prisma.entry.create({
      data: { monthId: month.id, section: "EXPENSE", columnId: column.id, label: "Strom", amount: 60 },
    }),
    prisma.entry.create({
      data: {
        monthId: month.id, section: "EXPENSE", columnId: column.id, label: "Internet", amount: 40, dueDay: 5,
        matchKey: "netz",
      },
    }),
    prisma.entry.create({ data: { ...reserveData, savingsAccountId: account.id } }),
    prisma.entry.create({ data: { ...reserveData, label: "Urlaub" } }),
  ]);
  const block = await prisma.tagesgeldBlock.create({
    data: { accountId: account.id, kind: "EINNAHMEN", name: "Einnahmen" },
  });
  const custom = await prisma.tagesgeldBlock.create({
    data: { accountId: account.id, kind: "CUSTOM", name: "ETF" },
  });
  const deposit = await prisma.tagesgeldEntry.create({
    data: { blockId: block.id, label: "Geheim", amount: 500, year: 2026 },
  });
  const rule = await prisma.categoryRule.create({
    data: { householdId, key: "kino", label: "Kino", section: "EXPENSE", columnName: "Luxus" },
  });
  const booking = (n: string, data: Partial<Prisma.TransactionUncheckedCreateInput>) =>
    prisma.transaction.create({
      data: {
        householdId, source: "MANUAL", externalId: n, bookingDate: new Date("2026-12-10"),
        amount: -60, counterparty: n, ...data,
      },
    });
  const inbox = await booking("Stadtwerke", {});
  const placed = await booking("Netz GmbH", {
    amount: -40, monthId: month.id, section: "EXPENSE", columnId: column.id, entryId: linkedEntry.id, entryManual: true,
  });
  const connection = await prisma.bankConnection.create({
    data: {
      householdId, userId: editor.id, aspspName: "Testbank", aspspCountry: "DE", sessionIdSealed: "x",
      validUntil: new Date("2027-05-01"),
      accounts: { create: { identificationHash: "h", uidSealed: "x", name: "Giro" } },
    },
    include: { accounts: true },
  });
  return {
    householdId, monthId: month.id, columnId: column.id, secondId: second.id, entryId: entry.id,
    linkedEntryId: linkedEntry.id, reserveId: reserve.id, openReserveId: openReserve.id, accountId: account.id,
    customId: custom.id, depositId: deposit.id, ruleId: rule.id, inboxId: inbox.id, placedId: placed.id,
    connectionId: connection.id, bankAccountId: connection.accounts[0].id,
    editor: editor.id, viewer: viewer.id, stranger: stranger.id,
  };
}

type Ids = Awaited<ReturnType<typeof seed>>;

/** Everything the household owns, as text. */
async function snapshot(householdId: string): Promise<string> {
  return JSON.stringify(
    await prisma.household.findUniqueOrThrow({
      where: { id: householdId },
      include: {
        memberships: { orderBy: { id: "asc" } },
        months: {
          orderBy: { id: "asc" },
          include: { columns: { orderBy: { id: "asc" } }, entries: { orderBy: { id: "asc" } } },
        },
        savingsAccounts: {
          orderBy: { id: "asc" },
          include: { blocks: { orderBy: { id: "asc" }, include: { entries: { orderBy: { id: "asc" } } } } },
        },
        transactions: { orderBy: { id: "asc" } },
        categoryRules: { orderBy: { id: "asc" } },
        installmentPlans: { orderBy: { id: "asc" } },
        bankConnections: { orderBy: { id: "asc" }, include: { accounts: { orderBy: { id: "asc" } } } },
      },
    }),
  );
}

const movement = { direction: "in", amount: "10", label: "Neu", date: "2026-12-10" };
const luxus = (i: Ids) => ({ kind: "column", columnId: i.secondId }) as const;

const WRITES: [name: string, run: (i: Ids) => Promise<unknown>][] = [
  ["setColumnEmoji", (i) => setColumnEmoji(form({ id: i.columnId, emoji: "🍕" }))],
  ["setEntryDueDay", (i) => setEntryDueDay(form({ id: i.entryId, day: 7 }))],
  ["setEntryMarkedPaid", (i) => setEntryMarkedPaid(i.entryId, true)],
  ["setEntryRecurrence", (i) => setEntryRecurrence(form({ id: i.entryId, repeat: 3, month: 12, day: 7 }))],
  ["setCarryOverride", (i) => setCarryOverride(i.monthId, "1")],
  ["closeAutofillNote", (i) => closeAutofillNote(form({ monthId: i.monthId }))],
  ["reorderColumns", (i) => reorderColumns({ monthId: i.monthId, ids: [i.secondId, i.columnId] })],
  ["deleteTagesgeldEntry", (i) => deleteTagesgeldEntry(form({ id: i.depositId }))],
  [
    "undoDelete (entry)",
    (i) =>
      undoDelete({
        kind: "entry",
        entry: {
          id: "forged-entry", section: "EXPENSE", label: "X", amount: "1.00", formula: null, position: 0,
          createdAt: new Date(), monthId: i.monthId, columnId: i.columnId, dueDay: null, repeatMonths: null,
          dueMonth: null, installmentCount: null, installmentFromYear: null, installmentFromMonth: null,
          installmentId: null, markedPaid: false, matchKey: null, savingsAccountId: null,
        },
        bookings: [{ id: i.placedId, ruleId: null, autoReason: null, entryManual: true }],
        depositId: i.depositId,
      }),
  ],
  [
    "undoDelete (movement)",
    (i) =>
      undoDelete({
        kind: "movement",
        movement: {
          id: "forged-movement", label: "X", amount: "1.00", formula: null, year: 2026, date: null, position: 0,
          createdAt: new Date(), sourceEntryId: null, fromBank: false, blockId: i.customId,
        },
      }),
  ],
  ["renameTagesgeldBlock", (i) => renameTagesgeldBlock(form({ id: i.customId, name: "X" }))],
  ["deleteCustomBlock", (i) => deleteCustomBlock(form({ id: i.customId }))],
  ["addSavingsMovement", (i) => addSavingsMovement(form({ accountId: i.accountId, ...movement }))],
  ["updateSavingsMovement", (i) => updateSavingsMovement(form({ id: i.depositId, ...movement }))],
  ["confirmBudgetDeposit", (i) => confirmBudgetDeposit(form({ entryId: i.reserveId }))],
  ["setReserveAccount", (i) => setReserveAccount(form({ entryId: i.openReserveId, accountId: i.accountId }))],
  ["linkBookings", (i) => linkBookings(i.entryId, [i.inboxId])],
  ["unlinkEntryBooking", (i) => unlinkEntryBooking(i.linkedEntryId, i.placedId)],
  ["setEntryAutoRecognition", (i) => setEntryAutoRecognition(i.linkedEntryId, false)],
  ["renameTransaction", (i) => renameTransaction(i.inboxId, "X")],
  ["clearColumnEntries", (i) => clearColumnEntries(i.columnId)],
  ["assignBookingsTo", (i) => assignBookingsTo(i.monthId, [i.inboxId], luxus(i))],
  ["takeOutTransaction", (i) => takeOutTransaction(i.placedId, true)],
  ["assignTransaction", (i) => assignTransaction({ transactionId: i.inboxId, choice: luxus(i) })],
  ["unassignTransaction", (i) => unassignTransaction(i.placedId)],
  [
    "splitTransaction",
    (i) =>
      splitTransaction({
        transactionId: i.inboxId,
        month: { year: 2026, month: 12 },
        parts: [
          { target: luxus(i), cents: 2000 },
          { target: { kind: "column", columnId: i.columnId }, cents: 4000 },
        ],
      }),
  ],
  [
    "createPlanFromBooking",
    (i) =>
      createPlanFromBooking({
        transactionId: i.inboxId, columnId: i.columnId, dueDay: 10, schedule: { kind: "repeat", every: 1 },
      }),
  ],
  ["deleteManualBooking", (i) => deleteManualBooking(i.inboxId)],
  ["removeRule", (i) => removeRule(i.ruleId)],
  ["setBankAccountRole", (i) => setBankAccountRole({ accountId: i.bankAccountId, role: "UNUSED", savingsAccountId: null })],
  ["disconnectBank", (i) => disconnectBank(form({ connectionId: i.connectionId }))],
];

const READS: [name: string, run: (i: Ids) => Promise<unknown>][] = [
  ["loadBookingDetail", (i) => loadBookingDetail(i.placedId)],
  ["loadColumnTransactions", (i) => loadColumnTransactions(i.columnId)],
  ["loadTargetTransactions", (i) => loadTargetTransactions(i.monthId, { kind: "section", section: "INCOME" })],
  ["loadAssignableBookings", (i) => loadAssignableBookings(i.monthId, luxus(i))],
  ["loadCategoryLinks", (i) => loadCategoryLinks(i.columnId)],
  ["loadEntryLinkPicker", (i) => loadEntryLinkPicker(i.entryId)],
  ["loadColumnInsights", (i) => loadColumnInsights(i.columnId)],
];

let ids: Ids;

beforeEach(async () => {
  // Bank sync is on, so a missing key can't hide a gap.
  vi.stubEnv("BANK_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
  await resetDatabase();
  ids = await seed();
});

afterAll(() => vi.unstubAllEnvs());

describe.each(["stranger", "viewer"] as const)("a %s changes nothing", (who) => {
  it.each(WRITES)("%s", async (_name, run) => {
    session.userId = ids[who];
    const before = await snapshot(ids.householdId);
    await run(ids);
    expect(await snapshot(ids.householdId)).toBe(before);
  });
});

describe("a stranger reads nothing", () => {
  it.each(READS)("%s", async (_name, run) => {
    session.userId = ids.stranger;
    expect(await run(ids)).toBeNull();
  });
});

describe("the same calls work for an editor", () => {
  it.each(WRITES)("%s", async (_name, run) => {
    session.userId = ids.editor;
    const before = await snapshot(ids.householdId);
    await run(ids);
    expect(await snapshot(ids.householdId)).not.toBe(before);
  });

  it.each(READS)("%s", async (_name, run) => {
    session.userId = ids.editor;
    expect(await run(ids)).not.toBeNull();
  });
});
