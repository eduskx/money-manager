// Suggested fixed costs in a category (T4, pick A) against a real database.
// Synthetic data.

import { Section } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { acceptSuggestions, loadColumnSuggestions } from "@/lib/column-suggestions";
import { prisma } from "@/lib/prisma";
import { resetDatabase } from "@/test/db";

const NOW = new Date("2026-12-22T10:00:00Z");
let home: string;
let seq = 0;
type Place = { id: string; fix: string; abos: string; essen: string };
let nov: Place, dec: Place, template: Place;

async function month(at: { year: number; month: number } | null): Promise<Place> {
  const row = await prisma.month.create({ data: { householdId: home, isTemplate: at === null, ...at } });
  const column = async (name: string, position: number, data = {}) =>
    (await prisma.expenseColumn.create({ data: { monthId: row.id, name, position, ...data } })).id;
  return {
    id: row.id,
    fix: await column("Fixkosten", 0, { fixed: true }),
    abos: await column("Abos", 1),
    essen: await column("Essen", 2, { budgetLimit: 300 }),
  };
}

/** Three monthly charges: Oct (before the plan), Nov and Dec. */
async function monthly(counterparty: string, amount: number, day: number, column?: "abos" | "essen") {
  for (const [m, place] of [[10, null], [11, nov], [12, dec]] as const) {
    await prisma.transaction.create({
      data: {
        householdId: home,
        source: "BANK_SYNC",
        externalId: `t${seq++}`,
        bookingDate: new Date(Date.UTC(2026, m - 1, day)),
        amount: -amount,
        counterparty,
        ...(column && place ? { monthId: place.id, section: Section.EXPENSE, columnId: place[column] } : {}),
      },
    });
  }
}

const names = (list: { name: string }[] | undefined) => (list ?? []).map((s) => s.name);
const labels = async (columnId: string) =>
  (await prisma.entry.findMany({ where: { columnId } })).map((e) => e.label).sort();

beforeEach(async () => {
  await resetDatabase();
  home = (await prisma.household.create({ data: { name: "Wir" } })).id;
  nov = await month({ year: 2026, month: 11 });
  dec = await month({ year: 2026, month: 12 });
  template = await month(null);
});

describe("loadColumnSuggestions", () => {
  it("sorts them into their category, inbox bookings into the Fixkosten, none into a Richtwert", async () => {
    await monthly("Muster Internet", 39.99, 12);
    await monthly("Beispiel Stream", 12.99, 8, "abos");
    await monthly("Kantine Beispiel", 50, 3, "essen");
    const found = await loadColumnSuggestions(home, dec.id, NOW);
    expect(names(found[dec.fix])).toEqual(["Muster Internet"]);
    expect(names(found[dec.abos])).toEqual(["Beispiel Stream"]);
    expect(found[dec.essen]).toBeUndefined();
  });

  it("maps a charge last booked in November to December's category", async () => {
    await monthly("Beispiel Strom", 80, 5, "abos");
    await prisma.transaction.deleteMany({ where: { monthId: dec.id } });
    await prisma.transaction.create({
      data: {
        householdId: home, source: "BANK_SYNC", externalId: "sep", counterparty: "Beispiel Strom",
        bookingDate: new Date("2026-09-05T00:00:00Z"), amount: -80,
      },
    });
    // 47 days later the rhythm counts as over, so look a little earlier.
    const found = await loadColumnSuggestions(home, dec.id, new Date("2026-12-10T10:00:00Z"));
    expect(names(found[dec.abos])).toEqual(["Beispiel Strom"]);
  });
});

describe("acceptSuggestions", () => {
  it("adds only the ticked ones, here and in the Monatsgrundlage, and stops suggesting them", async () => {
    await monthly("Muster Internet", 39.99, 12);
    await monthly("Beispiel Versicherung", 24.5, 1);
    const before = (await loadColumnSuggestions(home, dec.id, NOW))[dec.fix];
    const internet = before.find((s) => s.name === "Muster Internet")!;

    const result = await acceptSuggestions(home, dec.id, [internet.transactionId, "made-up"], NOW);
    expect(result).toEqual({ added: 1, refused: [] });
    expect(await labels(dec.fix)).toEqual(["Muster Internet"]);
    expect(await labels(template.fix)).toEqual(["Muster Internet"]);
    const entry = await prisma.entry.findFirstOrThrow({ where: { columnId: dec.fix } });
    expect(entry).toMatchObject({ dueDay: 12, repeatMonths: null });
    expect(await prisma.transaction.count({ where: { entryId: entry.id } })).toBe(1);
    expect(names((await loadColumnSuggestions(home, dec.id, NOW))[dec.fix])).toEqual(["Beispiel Versicherung"]);
  });

  it("does nothing for another household's month", async () => {
    await monthly("Muster Internet", 39.99, 12);
    const [s] = (await loadColumnSuggestions(home, dec.id, NOW))[dec.fix];
    const other = (await prisma.household.create({ data: { name: "Andere" } })).id;
    expect(await acceptSuggestions(other, dec.id, [s.transactionId], NOW)).toEqual({ added: 0, refused: [] });
    expect(await labels(dec.fix)).toEqual([]);
  });
});
