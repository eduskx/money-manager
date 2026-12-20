import { describe, expect, it } from "vitest";

import { isSameSet, moveItem, orderByNames } from "./column-order";

const col = (id: string, name: string, position: number) => ({ id, name, position });

describe("moveItem", () => {
  it("moves forward and back", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });
  it("clamps the target and ignores a bad source", () => {
    expect(moveItem(["a", "b"], 0, 9)).toEqual(["b", "a"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
});

describe("orderByNames", () => {
  it("applies the order by name, case-insensitive, and returns only changes", () => {
    const cols = [col("f", "Fixkosten", 0), col("l", "Lebensmittel", 1), col("z", "Freizeit", 2)];
    expect(orderByNames(cols, ["fixkosten", "Freizeit", "Lebensmittel"])).toEqual([
      { id: "z", position: 1 },
      { id: "l", position: 2 },
    ]);
  });

  it("keeps a column the order does not know behind its predecessor", () => {
    const cols = [col("f", "Fixkosten", 0), col("u", "Urlaub", 1), col("l", "Lebensmittel", 2)];
    // Lebensmittel moves to the front; Urlaub stays behind Fixkosten.
    expect(orderByNames(cols, ["Lebensmittel", "Fixkosten"])).toEqual([
      { id: "l", position: 0 },
      { id: "f", position: 1 },
      { id: "u", position: 2 },
    ]);
  });

  it("normalizes gaps in stored positions", () => {
    const cols = [col("a", "A", 3), col("b", "B", 7)];
    expect(orderByNames(cols, ["A", "B"])).toEqual([
      { id: "a", position: 0 },
      { id: "b", position: 1 },
    ]);
  });
});

describe("isSameSet", () => {
  it("accepts a permutation only", () => {
    expect(isSameSet(["b", "a"], ["a", "b"])).toBe(true);
    expect(isSameSet(["a", "a"], ["a", "b"])).toBe(false);
    expect(isSameSet(["a"], ["a", "b"])).toBe(false);
    expect(isSameSet(["a", "x"], ["a", "b"])).toBe(false);
  });
});
