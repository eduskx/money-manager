import { describe, expect, it } from "vitest";

import { hasRole, pickSuccessor, rolesAtLeast } from "./household-roles";

describe("hasRole", () => {
  it("lets every role do what it is asked for", () => {
    expect(hasRole("VIEWER", "VIEWER")).toBe(true);
    expect(hasRole("EDITOR", "EDITOR")).toBe(true);
    expect(hasRole("OWNER", "OWNER")).toBe(true);
  });

  it("lets higher roles do what lower roles may", () => {
    expect(hasRole("OWNER", "EDITOR")).toBe(true);
    expect(hasRole("OWNER", "VIEWER")).toBe(true);
    expect(hasRole("EDITOR", "VIEWER")).toBe(true);
  });

  it("never lets a lower role act as a higher one", () => {
    expect(hasRole("VIEWER", "EDITOR")).toBe(false);
    expect(hasRole("VIEWER", "OWNER")).toBe(false);
    expect(hasRole("EDITOR", "OWNER")).toBe(false);
  });
});

describe("rolesAtLeast", () => {
  it("lists the roles allowed to edit", () => {
    expect(rolesAtLeast("EDITOR").sort()).toEqual(["EDITOR", "OWNER"]);
  });

  it("lists every role for reading", () => {
    expect(rolesAtLeast("VIEWER").sort()).toEqual(["EDITOR", "OWNER", "VIEWER"]);
  });

  it("lists only OWNER for owner-only actions", () => {
    expect(rolesAtLeast("OWNER")).toEqual(["OWNER"]);
  });
});

describe("pickSuccessor", () => {
  const d = (day: number) => new Date(Date.UTC(2026, 0, day));

  it("keeps an existing owner", () => {
    expect(
      pickSuccessor([
        { id: "a", role: "OWNER", createdAt: d(5) },
        { id: "b", role: "EDITOR", createdAt: d(1) },
      ]),
    ).toBeNull();
  });

  it("prefers editors over viewers, then the longest-standing", () => {
    expect(
      pickSuccessor([
        { id: "v", role: "VIEWER", createdAt: d(1) },
        { id: "e2", role: "EDITOR", createdAt: d(3) },
        { id: "e1", role: "EDITOR", createdAt: d(2) },
      ])?.id,
    ).toBe("e1");
  });

  it("falls back to the oldest viewer", () => {
    expect(
      pickSuccessor([
        { id: "v2", role: "VIEWER", createdAt: d(2) },
        { id: "v1", role: "VIEWER", createdAt: d(1) },
      ])?.id,
    ).toBe("v1");
  });

  it("returns null when nobody is left", () => {
    expect(pickSuccessor([])).toBeNull();
  });
});
