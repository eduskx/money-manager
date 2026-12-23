import { describe, expect, it } from "vitest";

import { inviteTokenFromPath, safeNextPath } from "@/lib/invite-path";
import { createInviteToken } from "@/lib/invites";

describe("inviteTokenFromPath", () => {
  it("reads the token of our own invite paths only", () => {
    const token = createInviteToken();
    expect(inviteTokenFromPath(`/einladung/${token}`)).toBe(token);
    for (const other of [null, "", "/dashboard", token, `/einladung/${token}x`, `https://evil.example/einladung/${token}`]) {
      expect(inviteTokenFromPath(other)).toBeNull();
    }
  });
});

describe("safeNextPath", () => {
  const token = "A".repeat(43);

  it("allows invite and dashboard paths", () => {
    expect(safeNextPath(`/einladung/${token}`)).toBe(`/einladung/${token}`);
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
    expect(safeNextPath("/dashboard/haushalt")).toBe("/dashboard/haushalt");
  });

  it("falls back for anything else", () => {
    for (const bad of [
      undefined,
      "",
      "//evil.example",
      "https://evil.example",
      "/dashboard?x=1",
      "/einladung/short",
      "/dashboardx",
      "/\\evil.example",
    ]) {
      expect(safeNextPath(bad)).toBe("/dashboard");
    }
  });
});
