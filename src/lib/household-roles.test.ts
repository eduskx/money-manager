import { describe, expect, it } from "vitest";

import { hasRole, rolesAtLeast } from "./household-roles";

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
