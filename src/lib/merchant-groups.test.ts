import { describe, expect, it } from "vitest";

import { groupMerchants } from "./merchant-groups";

describe("groupMerchants", () => {
  const m = (name: string, count: number, monthCount: number, checked = true) => ({
    name,
    count,
    monthCount,
    checked,
  });

  it("puts unchecked merchants first, whatever month they are in", () => {
    const { unchecked, inMonth, other } = groupMerchants([
      m("Rewe", 9, 1),
      m("Neuer Laden", 1, 0, false),
      m("EDEKA Beispiel", 5, 3, false),
      m("Spotify AB", 2, 0),
    ]);
    expect(unchecked.map((x) => x.name)).toEqual(["EDEKA Beispiel", "Neuer Laden"]);
    expect(inMonth.map((x) => x.name)).toEqual(["Rewe"]);
    expect(other.map((x) => x.name)).toEqual(["Spotify AB"]);
  });

  it("puts checked merchants of the selected month before the others, by that month's bookings", () => {
    const { inMonth, other } = groupMerchants([
      m("Spotify AB", 2, 0),
      m("Rewe", 9, 1),
      m("EDEKA Beispiel", 5, 3),
      m("Domino's", 1, 0),
      m("Bäckerei Beispiel", 7, 0),
    ]);
    expect(inMonth.map((x) => x.name)).toEqual(["EDEKA Beispiel", "Rewe"]);
    expect(other.map((x) => x.name)).toEqual(["Bäckerei Beispiel", "Spotify AB", "Domino's"]);
  });

  it("breaks ties by all bookings, then by name", () => {
    const { inMonth, other } = groupMerchants([
      m("Zeta", 4, 2),
      m("Alpha", 4, 2),
      m("Beta", 6, 2),
      m("öko", 3, 0),
      m("Obst", 3, 0),
    ]);
    expect(inMonth.map((x) => x.name)).toEqual(["Beta", "Alpha", "Zeta"]);
    expect(other.map((x) => x.name)).toEqual(["Obst", "öko"]);
  });
});
