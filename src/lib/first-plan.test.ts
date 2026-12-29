import { describe, expect, it } from "vitest";

import { suggestCategory, suggestSalary, type IncomeBooking } from "./first-plan";

const booking = (date: string, amount: number, counterparty: string, purpose = "", bookingText = ""): IncomeBooking => ({
  date,
  amount,
  counterparty,
  purpose,
  bookingText,
});

describe("suggestSalary", () => {
  it("takes the newest booking that is called a salary", () => {
    expect(
      suggestSalary([
        booking("2026-11-28", 2100, "Muster GmbH", "Lohn/Gehalt 11"),
        booking("2026-12-28", 2150, "Muster GmbH", "", "GEHALTSEINGANG"),
        booking("2026-12-29", 5000, "Autohaus", "Verkauf"),
      ]),
    ).toBe(2150);
  });

  it("falls back to the same sender in two months, the largest one", () => {
    expect(
      suggestSalary([
        booking("2026-11-28", 2000, "Muster GmbH"),
        booking("2026-12-28", 2050, "MUSTER GMBH "),
        booking("2026-11-02", 400, "Untermieter"),
        booking("2026-12-02", 400, "Untermieter"),
      ]),
    ).toBe(2050);
  });

  it("stays silent when nothing is clear", () => {
    expect(
      suggestSalary([
        booking("2026-12-01", 900, "Anna"),
        booking("2026-12-20", 900, "Anna"),
        booking("2026-12-03", 350, "Casino", "Belohnung"),
        booking("2026-12-04", 60, "Muster GmbH", "Gehalt Rest"),
      ]),
    ).toBeNull();
    expect(suggestSalary([])).toBeNull();
  });
});

describe("suggestCategory", () => {
  it("offers Einkäufe until a category of that name is listed", () => {
    const own = (name: string) => ({ name, emoji: null, estimate: { amount: 0, per: "month" as const } });
    expect(suggestCategory([own("Auto")])).toEqual({
      name: "Einkäufe",
      emoji: "🛒",
      estimate: { amount: 200, per: "month" },
    });
    expect(suggestCategory([own("Auto"), own("einkäufe")])).toBeNull();
  });
});
