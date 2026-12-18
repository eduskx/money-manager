import { describe, expect, it } from "vitest";

import { remainderCents, signedPart, validateSplit, type SplitPart } from "./split";

const col = (id: string, cents: number): SplitPart => ({ target: { kind: "column", columnId: id }, cents });

describe("validateSplit", () => {
  it("accepts parts that add up to the whole amount", () => {
    expect(validateSplit(-6480, [col("a", 4000), col("b", 2480)])).toBeNull();
  });
  it("needs at least two parts", () => {
    expect(validateSplit(-6480, [col("a", 6480)])).toBe("too-few");
  });
  it("rejects a sum that is off by a cent", () => {
    expect(validateSplit(-6480, [col("a", 4000), col("b", 2479)])).toBe("sum");
  });
  it("rejects zero, negative and fractional shares", () => {
    expect(validateSplit(-100, [col("a", 100), col("b", 0)])).toBe("not-positive");
    expect(validateSplit(-100, [col("a", 150), col("b", -50)])).toBe("not-positive");
    expect(validateSplit(-100, [col("a", 50.5), col("b", 49.5)])).toBe("not-positive");
  });
  it("rejects the same category twice", () => {
    expect(validateSplit(-100, [col("a", 50), col("a", 50)])).toBe("duplicate");
  });
  it("rejects more than six parts", () => {
    const parts = Array.from({ length: 7 }, (_, i) => col(String(i), 1));
    expect(validateSplit(-7, parts)).toBe("too-many");
  });
  it("works for money that came in", () => {
    expect(
      validateSplit(5000, [col("a", 3000), { target: { kind: "section", section: "INCOME" }, cents: 2000 }]),
    ).toBeNull();
  });
});

describe("remainderCents / signedPart", () => {
  it("computes what is left for the last part", () => {
    expect(remainderCents(-6480, [4000])).toBe(2480);
    expect(remainderCents(-6480, [7000])).toBe(-520);
  });
  it("keeps the original's sign", () => {
    expect(signedPart(-6480, 4000)).toBe(-4000);
    expect(signedPart(6480, 4000)).toBe(4000);
  });
});
