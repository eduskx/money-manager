import { describe, expect, it } from "vitest";

import {
  createInviteToken,
  hashInviteToken,
  inviteExpiry,
  inviteState,
  isPlausibleToken,
} from "@/lib/invites";

describe("invite tokens", () => {
  it("are 43 url-safe characters and unique", () => {
    const a = createInviteToken();
    const b = createInviteToken();
    expect(isPlausibleToken(a)).toBe(true);
    expect(a).not.toBe(b);
  });

  it("hash deterministically and never equal the token", () => {
    const token = createInviteToken();
    expect(hashInviteToken(token)).toBe(hashInviteToken(token));
    expect(hashInviteToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(token)).not.toContain(token);
  });

  it("rejects malformed tokens", () => {
    expect(isPlausibleToken("")).toBe(false);
    expect(isPlausibleToken("a".repeat(42))).toBe(false);
    expect(isPlausibleToken(`${"a".repeat(42)}/`)).toBe(false);
  });
});

describe("inviteState", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const base = { acceptedAt: null, revokedAt: null, expiresAt: inviteExpiry(now) };

  it("is open within 7 days", () => {
    expect(inviteState(base, now)).toBe("open");
    expect(base.expiresAt.toISOString()).toBe("2026-12-23T12:00:00.000Z");
  });

  it("expires exactly at expiresAt", () => {
    expect(inviteState(base, base.expiresAt)).toBe("expired");
  });

  it("accepted wins over revoked and expired", () => {
    expect(inviteState({ ...base, acceptedAt: now, revokedAt: now }, now)).toBe("accepted");
    expect(inviteState({ ...base, revokedAt: now }, now)).toBe("revoked");
  });
});
