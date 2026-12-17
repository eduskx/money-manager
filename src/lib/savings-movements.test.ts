import { describe, expect, it } from "vitest";

import {
  dayInBerlin,
  depositDate,
  groupMovements,
  movementCaption,
  parseDay,
  pendingReserves,
  type Movement,
  type Reserve,
} from "./savings-movements";

const at = (iso: string) => new Date(iso);
const mv = (over: Partial<Movement>): Movement => ({
  id: over.id ?? "m",
  label: "x",
  amount: 0,
  formula: null,
  date: null,
  year: null,
  createdAt: at("2026-01-01T00:00:00Z"),
  fromBudget: false,
  fromBank: false,
  ...over,
});

describe("groupMovements", () => {
  it("groups by month, newest first, old year-only entries after that year's months", () => {
    const groups = groupMovements([
      mv({ id: "old", amount: 100, year: 2026 }),
      mv({ id: "nov", amount: 200, date: "2026-11-28", year: 2026 }),
      mv({ id: "dec1", amount: -435, date: "2026-12-08", year: 2026 }),
      mv({ id: "dec2", amount: 12.4, date: "2026-12-01", year: 2026 }),
      mv({ id: "y25", amount: 50, year: 2025 }),
    ]);
    expect(groups.map((g) => [g.key, g.title, g.total])).toEqual([
      ["2026-12", "Dezember 2026", -422.6],
      ["2026-11", "November 2026", 200],
      ["2026", "2026, ohne Datum", 100],
      ["2025", "2025", 50],
    ]);
    expect(groups[0].movements.map((m) => m.id)).toEqual(["dec1", "dec2"]);
  });

  it("orders the same day by when it was typed in, newest first", () => {
    const [g] = groupMovements([
      mv({ id: "a", date: "2026-12-05", createdAt: at("2026-12-05T08:00:00Z") }),
      mv({ id: "b", date: "2026-12-05", createdAt: at("2026-12-05T09:00:00Z") }),
    ]);
    expect(g.movements.map((m) => m.id)).toEqual(["b", "a"]);
  });
});

describe("movementCaption", () => {
  it("names the day and where the money came from", () => {
    expect(movementCaption(mv({ date: "2026-12-16", fromBudget: true }))).toBe("16. Dez. · aus dem Budget");
    expect(movementCaption(mv({ date: "2026-03-01", fromBudget: true, fromBank: true }))).toBe(
      "1. März · aus dem Budget, per Bank",
    );
    expect(movementCaption(mv({}))).toBe("");
  });
});

describe("pendingReserves", () => {
  const r = (over: Partial<Reserve>): Reserve => ({
    entryId: "e",
    label: "Notgroschen",
    amount: 200,
    year: 2026,
    month: 12,
    deposited: false,
    ...over,
  });

  it("asks for this and last month only, not for booked or empty reserves", () => {
    const list = pendingReserves(
      [
        r({ entryId: "dec" }),
        r({ entryId: "nov", month: 11 }),
        r({ entryId: "oct", month: 10 }),
        r({ entryId: "done", deposited: true }),
        r({ entryId: "zero", amount: 0 }),
      ],
      { year: 2026, month: 12 },
    );
    expect(list.map((x) => x.entryId)).toEqual(["dec", "nov"]);
  });

  it("reaches back across the new year", () => {
    const list = pendingReserves([r({ entryId: "dec25", year: 2025, month: 12 })], { year: 2026, month: 1 });
    expect(list).toHaveLength(1);
  });
});

describe("depositDate", () => {
  it("is today inside the month, else the month's last day", () => {
    expect(depositDate({ year: 2026, month: 12 }, "2026-12-17")).toBe("2026-12-17");
    expect(depositDate({ year: 2026, month: 11 }, "2026-12-17")).toBe("2026-11-30");
    expect(depositDate({ year: 2024, month: 2 }, "2024-03-02")).toBe("2024-02-29");
  });
});

describe("parseDay / dayInBerlin", () => {
  it("accepts real calendar days only", () => {
    expect(parseDay("2026-12-17")).toBe("2026-12-17");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("17.12.2026")).toBeNull();
    expect(parseDay("1999-12-31")).toBeNull();
  });

  it("uses Berlin's date", () => {
    expect(dayInBerlin(at("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });
});
