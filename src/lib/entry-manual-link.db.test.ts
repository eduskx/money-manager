// Linking a bank booking to a plan entry by hand (S4). All data synthetic.

import { Prisma, Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import {
  linkBookingsToEntry,
  loadLinkPicker,
  restoreLinks,
  setEntryRecognition,
  unlinkBooking,
} from "@/lib/entry-manual-link";
import { prisma } from "@/lib/prisma";
import { assignTransaction, categorizeInbox } from "@/lib/transactions";
import { resetDatabase } from "@/test/db";

let householdId: string;
let seq = 0;

async function tx(date: string, amount: number, counterparty: string, purpose: string | null = null) {
  return prisma.transaction.create({
    data: {
      householdId,
      source: "BANK_SYNC",
      externalId: `t${seq++}`,
      bookingDate: new Date(`${date}T00:00:00Z`),
      amount: new Prisma.Decimal(amount),
      counterparty,
      purpose,
    },
  });
}

async function seedMonth(year: number, month: number | null) {
  const m = await prisma.month.create({
    data: month === null ? { householdId, isTemplate: true } : { householdId, year, month },
  });
  const food = await prisma.expenseColumn.create({ data: { monthId: m.id, name: "Einkäufe", position: 0 } });
  const salary = await prisma.entry.create({ data: { monthId: m.id, section: Section.INCOME, label: "Gehalt", amount: 2365.77 } });
  const week1 = await prisma.entry.create({
    data: { monthId: m.id, section: Section.EXPENSE, columnId: food.id, label: "Woche 1", amount: 100 },
  });
  const week2 = await prisma.entry.create({
    data: { monthId: m.id, section: Section.EXPENSE, columnId: food.id, label: "Woche 2", amount: 100 },
  });
  return { month: m, food, salary, week1, week2 };
}

const reload = (id: string) => prisma.transaction.findUniqueOrThrow({ where: { id } });
const entryKey = async (id: string) => (await prisma.entry.findUniqueOrThrow({ where: { id } })).matchKey;

beforeEach(async () => {
  await resetDatabase();
  householdId = (await prisma.household.create({ data: { name: "Wir" } })).id;
});

describe("linking a booking to an entry by hand", () => {
  it("moves the salary to the entry's month, keeps the link and learns the sender for later months", async () => {
    const tpl = await seedMonth(0, null);
    const nov = await seedMonth(2026, 11);
    const dec = await seedMonth(2026, 12);
    const jan = await seedMonth(2027, 1);
    // Not recognisable: no "Gehalt" in it and 2.000 is outside ±10 %.
    const pay = await tx("2026-11-28", 2000, "Muster Moebel GmbH", "Lohn 11/2026");
    await categorizeInbox(prisma, householdId);
    expect((await reload(pay.id)).entryId).toBeNull();

    const picker = await loadLinkPicker(householdId, dec.salary.id);
    expect(picker?.others.map((b) => b.id)).toContain(pay.id);

    const res = await linkBookingsToEntry(householdId, dec.salary.id, [pay.id]);
    expect(res).toMatchObject({ ok: true, linked: 1, learnedKey: "muster moebel" });
    expect(await reload(pay.id)).toMatchObject({
      monthId: dec.month.id,
      section: "INCOME",
      entryId: dec.salary.id,
      entryManual: true,
      autoReason: null,
      ruleId: null,
    });
    expect(await entryKey(dec.salary.id)).toBe("muster moebel");
    expect(await entryKey(jan.salary.id)).toBe("muster moebel");
    expect(await entryKey(tpl.salary.id)).toBe("muster moebel");
    expect(await entryKey(nov.salary.id)).toBeNull();

    // Every later run keeps it.
    await categorizeInbox(prisma, householdId);
    expect(await reload(pay.id)).toMatchObject({ monthId: dec.month.id, entryId: dec.salary.id, entryManual: true });

    // Next month's salary links by itself through the learned sender.
    const next = await tx("2026-12-30", 2010, "Muster Moebel GmbH", "Lohn 12/2026");
    await categorizeInbox(prisma, householdId);
    expect(await reload(next.id)).toMatchObject({ monthId: jan.month.id, entryId: jan.salary.id });
  });

  it("keeps a chosen weekly entry that the automatic linking would not pick, and learns nothing", async () => {
    const dec = await seedMonth(2026, 12);
    const shop = await tx("2026-12-09", -100, "Rewe Markt", null);
    await linkBookingsToEntry(householdId, dec.week2.id, [shop.id]);
    await categorizeInbox(prisma, householdId);
    expect(await reload(shop.id)).toMatchObject({ columnId: dec.food.id, entryId: dec.week2.id, entryManual: true });
    expect(await entryKey(dec.week2.id)).toBeNull();

    // A second booking: Woche 2 is paid, so the automatic pick sees it as paid.
    const picker = await loadLinkPicker(householdId, dec.week2.id);
    expect(picker?.linked.map((b) => b.id)).toEqual([shop.id]);
  });

  it("undo puts the booking back and forgets the learned sender", async () => {
    const dec = await seedMonth(2026, 12);
    const pay = await tx("2026-12-01", 2000, "Muster Moebel GmbH");
    await categorizeInbox(prisma, householdId);
    const res = await linkBookingsToEntry(householdId, dec.salary.id, [pay.id]);
    if (!res.ok) throw new Error("not linked");
    expect(await restoreLinks(householdId, dec.salary.id, res.undo, res.learnedKey)).toBe(true);
    expect(await reload(pay.id)).toMatchObject({ monthId: null, entryId: null, entryManual: false });
    expect(await entryKey(dec.salary.id)).toBeNull();
  });

  it("unlink sends the booking to the inbox; recognition can be switched off and on", async () => {
    const dec = await seedMonth(2026, 12);
    const pay = await tx("2026-12-01", 2000, "Muster Moebel GmbH");
    await linkBookingsToEntry(householdId, dec.salary.id, [pay.id]);

    expect(await setEntryRecognition(householdId, dec.salary.id, false)).toBe(true);
    expect(await entryKey(dec.salary.id)).toBeNull();
    expect((await reload(pay.id)).entryId).toBe(dec.salary.id);
    expect(await setEntryRecognition(householdId, dec.salary.id, true)).toBe(true);
    expect(await entryKey(dec.salary.id)).toBe("muster moebel");

    expect(await unlinkBooking(householdId, dec.salary.id, pay.id)).toBe(true);
    expect(await reload(pay.id)).toMatchObject({ monthId: null, section: null, entryId: null, entryManual: false });
  });

  it("drops the manual mark once the booking is assigned elsewhere", async () => {
    const dec = await seedMonth(2026, 12);
    const shop = await tx("2026-12-09", -100, "Rewe Markt");
    await linkBookingsToEntry(householdId, dec.week2.id, [shop.id]);
    await assignTransaction({ householdId, transactionId: shop.id, choice: { kind: "section", section: "RUECKLAGE" }, learn: false });
    expect(await reload(shop.id)).toMatchObject({ section: "RUECKLAGE", entryId: null, entryManual: false });
  });

  it("refuses the wrong direction, another household's entry and the Standardplan", async () => {
    const tpl = await seedMonth(0, null);
    const dec = await seedMonth(2026, 12);
    const out = await tx("2026-12-09", -100, "Rewe Markt");
    expect(await linkBookingsToEntry(householdId, dec.salary.id, [out.id])).toEqual({ ok: false });
    expect(await linkBookingsToEntry(householdId, tpl.week1.id, [out.id])).toEqual({ ok: false });
    const other = (await prisma.household.create({ data: { name: "Andere" } })).id;
    expect(await linkBookingsToEntry(other, dec.week1.id, [out.id])).toEqual({ ok: false });
    expect(await loadLinkPicker(other, dec.week1.id)).toBeNull();
  });
});
