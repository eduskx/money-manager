import { describe, expect, it } from "vitest";
import { isNewEntryReady } from "./new-entry";

describe("isNewEntryReady", () => {
  it("needs a name and an amount", () => {
    expect(isNewEntryReady("", "")).toBe(false);
    expect(isNewEntryReady("Bonus", "")).toBe(false);
    expect(isNewEntryReady("", "500")).toBe(false);
    expect(isNewEntryReady("   ", "500")).toBe(false);
    expect(isNewEntryReady("Bonus", "500")).toBe(true);
  });

  it("accepts zero, German decimals and formulas", () => {
    expect(isNewEntryReady("Bonus", "0")).toBe(true);
    expect(isNewEntryReady("Bonus", "1.234,56")).toBe(true);
    expect(isNewEntryReady("Bonus", "=60+30")).toBe(true);
  });

  it("rejects amounts the app cannot read", () => {
    expect(isNewEntryReady("Bonus", "abc")).toBe(false);
    expect(isNewEntryReady("Bonus", "=60+")).toBe(false);
  });
});
