import { describe, expect, it } from "vitest";

import { freeAmountPer, isFreeAmountPeriod } from "./free-amount";

describe("freeAmountPer", () => {
  it("divides what is free by the days left", () => {
    expect(freeAmountPer(914.19, 16, "DAY")).toEqual({ amount: 914.19 / 16, unit: "Tag" });
  });

  it("shows seven days' worth per week", () => {
    expect(freeAmountPer(700, 28, "WEEK")).toEqual({ amount: 175, unit: "Woche" });
  });

  it("never shows more per week than is free", () => {
    expect(freeAmountPer(90, 3, "WEEK")).toEqual({ amount: 90, unit: "Woche" });
  });

  it("has nothing to say for past months or when nothing is free", () => {
    expect(freeAmountPer(500, null, "DAY")).toBeNull();
    expect(freeAmountPer(0, 10, "WEEK")).toBeNull();
    expect(freeAmountPer(-20, 10, "DAY")).toBeNull();
  });
});

describe("isFreeAmountPeriod", () => {
  it("accepts only DAY and WEEK", () => {
    expect(isFreeAmountPeriod("WEEK")).toBe(true);
    expect(isFreeAmountPeriod("MONTH")).toBe(false);
    expect(isFreeAmountPeriod(undefined)).toBe(false);
  });
});
