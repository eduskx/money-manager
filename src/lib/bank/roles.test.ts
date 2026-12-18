import { describe, expect, it } from "vitest";

import { normalizeIban, pickBalance, suggestedRole } from "./roles";

describe("suggestedRole", () => {
  it("suggests savings for the bank's savings type only", () => {
    expect(suggestedRole("SVGS")).toBe("SAVINGS");
    expect(suggestedRole("svgs")).toBe("SAVINGS");
    expect(suggestedRole("CACC")).toBe("BUDGET");
    expect(suggestedRole(null)).toBe("BUDGET");
  });
});

describe("normalizeIban", () => {
  it("strips spaces and upper-cases", () => {
    expect(normalizeIban("de00 1234 5678")).toBe("DE0012345678");
    expect(normalizeIban("  ")).toBeNull();
    expect(normalizeIban(null)).toBeNull();
  });
});

describe("pickBalance", () => {
  const b = (amount: string, balance_type: string | null, currency = "EUR") => ({
    balance_amount: { amount, currency },
    balance_type,
  });

  it("prefers the booked balance", () => {
    expect(pickBalance([b("10.00", "ITAV"), b("12.50", "CLBD")])).toBe(12.5);
    expect(pickBalance([b("7", "OTHER")])).toBe(7);
  });

  it("needs a euro balance", () => {
    expect(pickBalance([b("5", "CLBD", "USD")])).toBeNull();
    expect(pickBalance([])).toBeNull();
  });
});
