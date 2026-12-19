import { describe, expect, it } from "vitest";

import { groupMerchants } from "./merchant-groups";

describe("groupMerchants", () => {
  it("puts unchecked merchants first by bookings, checked ones below by name", () => {
    const m = (name: string, checked: boolean, count: number) => ({ name, checked, count });
    const { open, checked } = groupMerchants([
      m("Spotify AB", false, 2),
      m("Rewe", true, 9),
      m("EDEKA Beispiel", false, 5),
      m("Domino's", true, 1),
      m("Bäckerei Beispiel", false, 2),
    ]);
    expect(open.map((x) => x.name)).toEqual(["EDEKA Beispiel", "Bäckerei Beispiel", "Spotify AB"]);
    expect(checked.map((x) => x.name)).toEqual(["Domino's", "Rewe"]);
  });
});
