import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { budgetNote, transferLabel } from "./savings-bank";

describe("transferLabel", () => {
  it("names the direction and the other account", () => {
    expect(transferLabel(true, "Girokonto", null)).toBe("Vom Girokonto");
    expect(transferLabel(false, "Girokonto", "  ")).toBe("Aufs Girokonto");
  });

  it("adds the purpose, shortened", () => {
    expect(transferLabel(false, "Girokonto", "Puffer")).toBe("Aufs Girokonto · Puffer");
    expect(transferLabel(true, "Girokonto", "x".repeat(50))).toBe(`Vom Girokonto · ${"x".repeat(40)}…`);
  });
});

describe("budgetNote", () => {
  it("says what the budget leg counted as", () => {
    expect(budgetNote("RUECKLAGE")).toBe("Rücklage im Budget");
    expect(budgetNote("INCOME")).toBe("Einnahme im Budget");
    expect(budgetNote("EXPENSE")).toBeNull();
    expect(budgetNote(null)).toBeNull();
  });
});
