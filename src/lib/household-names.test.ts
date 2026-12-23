import { describe, expect, it } from "vitest";

import { householdDisplayName, PERSONAL_NAME } from "./household-names";

const edu = { userId: "edu", name: "Edu", role: "OWNER" as const };
const lena = { userId: "lena", name: "Lena", role: "EDITOR" as const };
const home = { id: "hh_edu", name: PERSONAL_NAME };

describe("householdDisplayName", () => {
  it("keeps the personal name for the person it belongs to", () => {
    expect(householdDisplayName(home, [edu, lena], "edu")).toBe("Persönlich");
  });

  it("names the owner for other members and for invited people", () => {
    expect(householdDisplayName(home, [edu, lena], "lena")).toBe("Haushalt von Edu");
    expect(householdDisplayName(home, [edu], null)).toBe("Haushalt von Edu");
  });

  it("shows a chosen name to everybody", () => {
    const renamed = { ...home, name: "Wir zwei" };
    for (const viewer of ["edu", "lena", null]) {
      expect(householdDisplayName(renamed, [edu, lena], viewer)).toBe("Wir zwei");
    }
  });

  it("still names the first person when there is a second owner", () => {
    const coOwner = { ...lena, role: "OWNER" as const };
    expect(householdDisplayName(home, [coOwner, edu], "lena")).toBe("Haushalt von Edu");
  });

  it("names the new owner once the first person has left", () => {
    const heir = { ...lena, role: "OWNER" as const };
    expect(householdDisplayName(home, [heir], "lena")).toBe("Haushalt von Lena");
  });

  it("works for an owner without a name", () => {
    expect(householdDisplayName(home, [{ ...edu, name: " " }], "lena")).toBe("Geteilter Haushalt");
  });
});
