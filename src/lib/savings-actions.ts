"use server";

// Server actions for savings accounts as a list of movements, and for the
// link between plan reserves and accounts (simplify S4). Writing needs EDITOR
// in the household the row belongs to; anything else is a silent no-op, like
// every other action. Input is validated here, never trusted from the form.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma, Section, TagesgeldKind } from "@prisma/client";
import { z } from "zod";

import { auth } from "@/auth";
import { readAmountInput } from "@/lib/calc";
import { memberOf } from "@/lib/household";
import { prisma } from "@/lib/prisma";
import { bookLinkedDeposits, bookReserve, dayToDate, movementBlockId } from "@/lib/savings-deposits";
import { dayInBerlin, parseDay, type MovementDirection } from "@/lib/savings-movements";
import { yearMonthInBerlin } from "@/lib/savings-types";

async function requireUserId(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return session.user.id;
}

function revalidateSavings() {
  revalidatePath("/dashboard", "layout");
}

const Id = z.string().min(1).max(64);
const Direction = z.enum(["in", "out"]);
/** Largest amount that fits Decimal(12,2) with room. */
const MAX_AMOUNT = 100_000_000;

const MovementInput = z.object({
  direction: Direction,
  amount: z.string().max(200),
  label: z.string().trim().max(120),
  date: z.string().max(10),
});

const DEFAULT_LABEL: Record<MovementDirection, string> = { in: "Einzahlung", out: "Abhebung" };

/** Amount (positive), formula, label and day of a movement form, or null. */
function readMovement(formData: FormData) {
  const parsed = MovementInput.safeParse({
    direction: formData.get("direction"),
    amount: formData.get("amount") ?? "",
    label: formData.get("label") ?? "",
    date: formData.get("date") ?? "",
  });
  if (!parsed.success) return null;
  const { amount, formula } = readAmountInput(parsed.data.amount);
  if (amount === null || amount <= 0 || amount > MAX_AMOUNT) return null;
  const day = parsed.data.date ? parseDay(parsed.data.date) : dayInBerlin(new Date());
  if (!day) return null;
  return {
    direction: parsed.data.direction,
    amount: new Prisma.Decimal(amount.toFixed(2)),
    formula,
    label: parsed.data.label || DEFAULT_LABEL[parsed.data.direction],
    day,
  };
}

/** "Einzahlen" / "Abheben": a new movement on the account. */
export async function addSavingsMovement(formData: FormData) {
  const userId = await requireUserId();
  const accountId = Id.safeParse(formData.get("accountId"));
  const input = readMovement(formData);
  if (!accountId.success || !input) return;

  const account = await prisma.savingsAccount.findFirst({
    where: { id: accountId.data, household: memberOf(userId, "EDITOR") },
    select: { id: true },
  });
  if (!account) return;

  const blockId = await movementBlockId(prisma, account.id, input.direction);
  await prisma.tagesgeldEntry.create({
    data: {
      blockId,
      label: input.label,
      amount: input.amount,
      formula: input.formula,
      date: dayToDate(input.day),
      year: Number(input.day.slice(0, 4)),
    },
  });
  revalidateSavings();
}

/**
 * Changes a movement: amount, name, day, even the direction (it then moves
 * to the other block of the same account). A deposit the app booked from the
 * bank becomes a person's from now on, so the bank no longer overwrites it.
 */
export async function updateSavingsMovement(formData: FormData) {
  const userId = await requireUserId();
  const id = Id.safeParse(formData.get("id"));
  const input = readMovement(formData);
  if (!id.success || !input) return;

  const entry = await prisma.tagesgeldEntry.findFirst({
    where: {
      id: id.data,
      block: {
        kind: { in: [TagesgeldKind.EINNAHMEN, TagesgeldKind.AUSGABEN] },
        account: { household: memberOf(userId, "EDITOR") },
      },
    },
    select: { id: true, block: { select: { accountId: true } } },
  });
  if (!entry) return;

  const blockId = await movementBlockId(prisma, entry.block.accountId, input.direction);
  await prisma.tagesgeldEntry.update({
    where: { id: entry.id },
    data: {
      blockId,
      label: input.label,
      amount: input.amount,
      formula: input.formula,
      date: dayToDate(input.day),
      year: Number(input.day.slice(0, 4)),
      fromBank: false,
    },
  });
  revalidateSavings();
}

/** "Eingezahlt": the reserve of a month becomes a deposit on its account. */
export async function confirmBudgetDeposit(formData: FormData) {
  const userId = await requireUserId();
  const entryId = Id.safeParse(formData.get("entryId"));
  if (!entryId.success) return;

  const entry = await prisma.entry.findFirst({
    where: { id: entryId.data, month: { household: memberOf(userId, "EDITOR") } },
    select: { id: true, month: { select: { householdId: true } } },
  });
  if (!entry) return;

  await bookReserve(prisma, entry.month.householdId, entry.id);
  revalidateSavings();
}

/**
 * Sets (or clears, with an empty value) the savings account of a reserve.
 * Like the due day it is "jeden Monat": the reserve of the same name in the
 * Vorlage and in every later month gets it too. Set on the Vorlage, it also
 * reaches the months from the current one on. Deposits already booked stay:
 * that money moved.
 */
export async function setReserveAccount(formData: FormData) {
  const userId = await requireUserId();
  const entryId = Id.safeParse(formData.get("entryId"));
  const rawAccount = formData.get("accountId");
  const accountId = rawAccount === "" ? null : Id.safeParse(rawAccount).data;
  if (!entryId.success || accountId === undefined) return;

  const entry = await prisma.entry.findFirst({
    where: { id: entryId.data, section: Section.RUECKLAGE, month: { household: memberOf(userId, "EDITOR") } },
    select: { id: true, label: true, month: { select: { householdId: true, year: true, month: true } } },
  });
  if (!entry) return;
  const { householdId } = entry.month;

  if (accountId) {
    const account = await prisma.savingsAccount.findFirst({ where: { id: accountId, householdId }, select: { id: true } });
    if (!account) return;
  }

  const from =
    entry.month.year !== null && entry.month.month !== null
      ? { year: entry.month.year, month: entry.month.month, inclusive: false }
      : { ...yearMonthInBerlin(new Date()), inclusive: true };
  const later = [
    { year: { gt: from.year } },
    { year: from.year, month: from.inclusive ? { gte: from.month } : { gt: from.month } },
  ];

  await prisma.$transaction(async (db) => {
    await db.entry.update({ where: { id: entry.id }, data: { savingsAccountId: accountId } });
    await db.entry.updateMany({
      where: {
        id: { not: entry.id },
        section: Section.RUECKLAGE,
        label: { equals: entry.label, mode: "insensitive" },
        month: { householdId, OR: [{ isTemplate: true }, ...later] },
      },
      data: { savingsAccountId: accountId },
    });
    await bookLinkedDeposits(db, householdId);
  });
  revalidateSavings();
}
