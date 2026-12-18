import { describe, expect, it } from "vitest";

import { groupMerchants } from "./merchant-groups";

describe("groupMerchants", () => {
  it("puts unnamed merchants first by bookings, renamed ones below by name", () => {
    const m = (name: string, own: boolean, count: number) => ({ name, own, count });
    const { unnamed, named } = groupMerchants([
      m("Spotify AB", false, 2),
      m("Rewe", true, 9),
      m("EDEKA Beispiel", false, 5),
      m("Domino's", true, 1),
      m("Bäckerei Beispiel", false, 2),
    ]);
    expect(unnamed.map((x) => x.name)).toEqual(["EDEKA Beispiel", "Bäckerei Beispiel", "Spotify AB"]);
    expect(named.map((x) => x.name)).toEqual(["Domino's", "Rewe"]);
  });
});
