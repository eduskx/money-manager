import { describe, expect, it } from "vitest";

import { isFormulaInput, parseAmount, parseMoney, readAmountInput } from "./calc";

describe("isFormulaInput", () => {
  it.each(["=60+30", "60+30", "100/4", "2*3", "60-20", "60 - 20", "=42"])(
    "treats %j as a formula",
    (input) => {
      expect(isFormulaInput(input)).toBe(true);
    },
  );

  it.each(["-50", "1.730,87", "60,50", "60.50", "", "  "])(
    "treats %j as a plain amount",
    (input) => {
      expect(isFormulaInput(input)).toBe(false);
    },
  );

  it("ignores the euro sign", () => {
    expect(isFormulaInput("60 €")).toBe(false);
    expect(isFormulaInput("60€+30€")).toBe(true);
  });
});

describe("parseAmount: plain amounts", () => {
  it.each([
    ["1.730,87", 1730.87],
    ["60,00", 60],
    ["60,50", 60.5],
    ["60.50", 60.5],
    ["1730", 1730],
    ["-50", -50],
    ["-12,34", -12.34],
    ["  42  ", 42],
    ["42 €", 42],
    ["€42", 42],
  ])("parses %j as %d", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each(["", "   ", "€", "abc", "12abc", "1,2,3"])(
    "returns null for %j",
    (input) => {
      expect(parseAmount(input)).toBeNull();
    },
  );
});

describe("parseAmount: formulas", () => {
  it.each([
    ["=60+30", 90],
    ["60+30", 90],
    ["100/4", 25],
    ["(60+40)*2", 200],
    ["=2+3*4", 14],
    ["=(2+3)*4", 20],
    ["=10-2-3", 5],
    ["=100/10/2", 5],
    ["=-5+10", 5],
    ["=-(2+3)", -5],
    ["=+5", 5],
    ["= 60 + 30", 90],
    ["=60,5+0,25", 60.75],
    ["=60.5+0.25", 60.75],
    ["=.5+.5", 1],
    ["60€+30€", 90],
  ])("evaluates %j to %d", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it("rounds the result to two decimals (cents)", () => {
    expect(parseAmount("=10/3")).toBe(3.33);
    expect(parseAmount("=2/3")).toBe(0.67);
    expect(parseAmount("=0.1+0.2")).toBe(0.3);
  });

  it.each([
    ["=", "empty formula"],
    ["=1/0", "division by zero"],
    ["=(1+2", "missing closing parenthesis"],
    ["=1+2)", "unexpected closing parenthesis"],
    ["=1+", "dangling operator"],
    ["=*2", "leading binary operator"],
    ["=1..2+1", "malformed number"],
    ["=2^3", "unsupported operator"],
    ["=alert(1)", "code instead of numbers"],
  ])("returns null for %j (%s)", (input) => {
    expect(parseAmount(input)).toBeNull();
  });
});

describe("readAmountInput", () => {
  it("returns no formula for a plain amount", () => {
    expect(readAmountInput("1.730,87")).toEqual({
      amount: 1730.87,
      formula: null,
    });
  });

  it("keeps the formula and normalizes dots to commas", () => {
    expect(readAmountInput(" =60.5+30 ")).toEqual({
      amount: 90.5,
      formula: "=60,5+30",
    });
  });

  it("keeps an invalid formula but returns no amount", () => {
    expect(readAmountInput("=1/0")).toEqual({ amount: null, formula: "=1/0" });
  });
});

describe("parseMoney", () => {
  it.each([
    ["2.400", 2400],
    ["1.500,50 €", 1500.5],
    ["60.50", 60.5],
    ["25,00", 25],
    ["=60+30", 90],
  ])("reads %s as %d", (raw, value) => {
    expect(parseMoney(raw)).toBe(value);
  });
});
