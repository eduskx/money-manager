import { describe, expect, it } from "vitest";

import { passkeyName } from "@/lib/passkey-names";
import { newPasswordSchema } from "@/lib/password-rules";
import { normalizeCode } from "@/lib/recovery-code-format";

describe("normalizeCode", () => {
  it("ignores case, spaces and dashes", () => {
    expect(normalizeCode(" k7qm 2xdp-9rta ")).toBe("K7QM2XDP9RTA");
  });
});

describe("newPasswordSchema", () => {
  const ok = (p: string) => newPasswordSchema.safeParse(p).success;
  it("wants 15 characters and at most what bcrypt reads", () => {
    expect(ok("a".repeat(14))).toBe(false);
    expect(ok("a".repeat(15))).toBe(true);
    expect(ok("a".repeat(72))).toBe(true);
    expect(ok("ä".repeat(37))).toBe(false); // 74 bytes
  });
});

describe("passkeyName", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)";
  it("names the device and numbers a second one", () => {
    expect(passkeyName(IPHONE, true, [])).toBe("iPhone");
    expect(passkeyName(IPHONE, true, ["iPhone", "iPhone 2"])).toBe("iPhone 3");
  });
  it("does not call a phone used from the PC a PC", () => {
    expect(passkeyName("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false, [])).toBe("Anderes Gerät");
  });
});
