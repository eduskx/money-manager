import { describe, expect, it } from "vitest";

import { parseGermanAmountMinor, parseGermanDate } from "./values";

describe("parseGermanAmountMinor", () => {
  it.each([
    ["-1.234,56", -123456],
    ["2.450,00", 245000],
    ["12,3", 1230],
    ["-3,20 €", -320],
    ["+5", 500],
    ["0,00", 0],
    ["-0,00", 0],
    ["1234,56", 123456],
  ])("parses %j", (input, expected) => {
    expect(parseGermanAmountMinor(input)).toBe(expected);
  });

  it.each(["", "abc", "1,234.56", "12,345", "1.23,00", "--1"])(
    "rejects %j",
    (input) => {
      expect(parseGermanAmountMinor(input)).toBeNull();
    },
  );
});

describe("parseGermanDate", () => {
  it.each([
    ["05.03.24", "2024-03-05"],
    ["5.3.2024", "2024-03-05"],
    ["29.02.2028", "2028-02-29"],
  ])("parses %j", (input, expected) => {
    expect(parseGermanDate(input)).toBe(expected);
  });

  it.each(["", "31.02.2026", "2026-03-05", "05.13.26"])("rejects %j", (input) => {
    expect(parseGermanDate(input)).toBeNull();
  });
});
