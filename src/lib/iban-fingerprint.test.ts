import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { accountFingerprint, isFingerprint, lastFour } from "./iban-fingerprint";

const IBAN = "DE00123456789000004321";

beforeEach(() => {
  vi.stubEnv("BANK_ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
  vi.stubEnv("AUTH_SECRET", "secret");
});
afterEach(() => vi.unstubAllEnvs());

describe("accountFingerprint", () => {
  it("is the same for every spelling and gives nothing of the IBAN away", () => {
    const print = accountFingerprint("h1", IBAN)!;
    expect(accountFingerprint("h1", "de00 1234 5678 9000 0043 21")).toBe(print);
    expect(isFingerprint(print)).toBe(true);
    expect(print).toMatch(/^#[0-9A-F]{64}$/);
  });

  it("leaves a fingerprint alone, also after the comparisons' normalizing", () => {
    const print = accountFingerprint("h1", IBAN)!;
    expect(accountFingerprint("h1", print)).toBe(print);
    expect(print.replace(/\s+/g, "").toUpperCase()).toBe(print);
  });

  it("differs per account, household and key", () => {
    const print = accountFingerprint("h1", IBAN);
    expect(accountFingerprint("h1", "DE00123456789000004322")).not.toBe(print);
    expect(accountFingerprint("h2", IBAN)).not.toBe(print);
    vi.stubEnv("BANK_ENCRYPTION_KEY", Buffer.alloc(32, 2).toString("base64"));
    expect(accountFingerprint("h1", IBAN)).not.toBe(print);
  });

  it("keeps nothing as nothing and refuses to work without a key", () => {
    expect(accountFingerprint("h1", null)).toBeNull();
    expect(accountFingerprint("h1", "  ")).toBeNull();
    vi.stubEnv("BANK_ENCRYPTION_KEY", "");
    expect(accountFingerprint("h1", IBAN)).not.toBeNull();
    vi.stubEnv("AUTH_SECRET", "");
    expect(() => accountFingerprint("h1", IBAN)).toThrow();
  });
});

describe("lastFour", () => {
  it("reads the end of an IBAN, never of a fingerprint", () => {
    expect(lastFour("DE00 1234 5678 9000 0043 21")).toBe("4321");
    expect(lastFour(accountFingerprint("h1", IBAN))).toBeNull();
    expect(lastFour(null)).toBeNull();
  });
});
