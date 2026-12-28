// "Absender merken" (Edu, 2026-12-28): the salary placed in the next month
// once teaches its sender. No month plans a salary here. Synthetic data.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { loadBalanceBasis } from "@/lib/balance-left-db";
import { assignBookings } from "@/lib/booking-picker-db";
import { deleteRule, restoreRule } from "@/lib/category-rules";
import { loadMonthChain } from "@/lib/month-chain";
import { prisma } from "@/lib/prisma";
import { assignTransaction, categorizeInbox } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

const GIRO = "DE00100000000000001111";
const INCOME = { kind: "section", section: "INCOME" } as const;
const NOV = { year: 2026, month: 11 };
const DEC = { year: 2026, month: 12 };
const JAN = { year: 2027, month: 1 };

let householdId: string;
let nov: string;
let dec: string;
let jan: string;
let seq = 0;

async function salary(date: string, extra: Partial<Prisma.TransactionUncheckedCreateInput> = {}) {
  const t = await prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      account: GIRO,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(2000),
      counterparty: "Muster Werke GmbH",
      purpose: "Lohn",
      ...extra,
    },
  });
  return t.id;
}

const place = (transactionId: string, month: { year: number; month: number }, learn = false) =>
  assignTransaction({ householdId, transactionId, choice: INCOME, month, learn });
const monthOf = async (id: string) => (await prisma.transaction.findUniqueOrThrow({ where: { id } })).monthId;
const rules = () => prisma.categoryRule.findMany({ where: { householdId }, select: { section: true, monthOffset: true } });
const newMonth = async (ym: { year: number; month: number }) =>
  (await prisma.month.create({ data: { householdId, ...ym } })).id;

beforeEach(async () => {
  await resetDatabase();
  const user = await prisma.user.create({ data: { name: "Erika", email: "erika@example.invalid", passwordHash: "x" } });
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
  await prisma.membership.create({ data: { userId: user.id, householdId, role: "OWNER" } });
  const connection = await prisma.bankConnection.create({
    data: { householdId, userId: user.id, aspspName: "DKB", aspspCountry: "DE", sessionIdSealed: "x", validUntil: new Date("2027-06-01") },
  });
  await prisma.bankAccount.create({
    data: {
      connectionId: connection.id,
      identificationHash: "giro",
      uidSealed: "x",
      iban: GIRO,
      balance: new Prisma.Decimal(2700),
      balanceAt: new Date("2026-12-28T10:00:00Z"),
    },
  });
  nov = await newMonth(NOV);
  dec = await newMonth(DEC);
  jan = await newMonth(JAN);
});

describe("salary placed in the next month by hand", () => {
  it("leaves the running month and counts once in the next", async () => {
    const id = await salary("2026-12-28", { monthId: dec, section: Section.INCOME });
    await place(id, JAN);
    expect(await loadBalanceBasis(prisma, householdId, DEC)).toMatchObject({ balance: 2700, held: 2000 });
    const chain = await loadMonthChain(householdId, true, new Date("2026-12-28T14:00:00Z"));
    expect(chain.get("2027-1")).toMatchObject({ carry: 700, carryIsToday: true });
  });

  it("is held without any memory too: the place decides", async () => {
    await salary("2026-12-10", { monthId: jan, section: Section.INCOME });
    await salary("2026-12-11", { monthId: nov, section: Section.INCOME });
    expect(await loadBalanceBasis(prisma, householdId, DEC)).toMatchObject({ held: 2000 });
  });
});

describe("remembering the sender", () => {
  it("counts the next salary for the next month by itself, any amount", async () => {
    await place(await salary("2026-11-30", { monthId: nov, section: Section.INCOME }), DEC);
    expect(await rules()).toEqual([{ section: "INCOME", monthOffset: 1 }]);

    const next = await salary("2026-12-28", { amount: new Prisma.Decimal(3100) });
    const midMonth = await salary("2026-12-10");
    await categorizeInbox(prisma, householdId);
    await categorizeInbox(prisma, householdId);
    expect(await monthOf(next)).toBe(jan);
    expect(await monthOf(midMonth)).toBe(dec);
  });

  it("waits in the inbox, held aside, until the next month exists", async () => {
    await place(await salary("2026-11-30", { monthId: nov, section: Section.INCOME }), DEC);
    await prisma.month.delete({ where: { id: jan } });
    const next = await salary("2026-12-28");
    await categorizeInbox(prisma, householdId);
    expect(await monthOf(next)).toBeNull();
    expect(await loadBalanceBasis(prisma, householdId, DEC)).toMatchObject({ held: 2000 });
  });

  it("does not move earlier salaries, when learning or when unlearning", async () => {
    const rule = await prisma.categoryRule.create({
      data: { householdId, key: "muster werke", label: "Muster Werke GmbH", section: Section.INCOME },
    });
    const old = await salary("2026-11-28", { monthId: nov, section: Section.INCOME, ruleId: rule.id });
    const id = await salary("2026-12-28", { monthId: dec, section: Section.INCOME, ruleId: rule.id });
    await place(id, JAN);
    const auto = await salary("2026-12-29");
    await categorizeInbox(prisma, householdId);
    expect([await monthOf(old), await monthOf(auto)]).toEqual([nov, jan]);

    await place(id, DEC);
    expect(await rules()).toEqual([{ section: "INCOME", monthOffset: 0 }]);
    await categorizeInbox(prisma, householdId);
    expect([await monthOf(old), await monthOf(id), await monthOf(auto)]).toEqual([nov, dec, jan]);
  });

  it("learns from the picker of the next month", async () => {
    const id = await salary("2026-12-28", { monthId: dec, section: Section.INCOME });
    expect(await assignBookings(householdId, jan, [id], INCOME)).toBe(1);
    expect(await rules()).toEqual([{ section: "INCOME", monthOffset: 1 }]);
  });

  it("learns nothing from mid-month money, own transfers and an open booking placed once", async () => {
    await place(await salary("2026-12-10", { monthId: dec, section: Section.INCOME }), JAN);
    await place(await salary("2026-12-28", { monthId: dec, section: Section.INCOME, counterpartyIban: GIRO }), JAN);
    await place(await salary("2026-12-28"), JAN);
    expect(await rules()).toEqual([]);
  });

  it("never turns a rule for something else into income", async () => {
    await prisma.categoryRule.create({ data: { householdId, key: "muster werke", label: "M", ignore: true } });
    await place(await salary("2026-12-28", { monthId: dec, section: Section.INCOME }), JAN);
    expect(await rules()).toEqual([{ section: null, monthOffset: 0 }]);
  });

  it("survives deleting the rule and undoing that", async () => {
    await place(await salary("2026-12-28"), JAN, true);
    const { id } = await prisma.categoryRule.findFirstOrThrow({ where: { householdId } });
    const deleted = await deleteRule(householdId, id);
    await restoreRule(householdId, deleted!);
    expect(await rules()).toEqual([{ section: "INCOME", monthOffset: 1 }]);
  });
});
