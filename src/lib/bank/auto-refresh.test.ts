import { describe, expect, it } from "vitest";

import { autoSyncMessage, RETURN_REFRESH_AFTER_MS, shouldRefreshOnReturn } from "./auto-refresh";

describe("shouldRefreshOnReturn", () => {
  const now = 1_000_000_000;

  it("does nothing when the app was never hidden", () => {
    expect(shouldRefreshOnReturn(null, now)).toBe(false);
  });

  it("waits for the threshold", () => {
    expect(shouldRefreshOnReturn(now - RETURN_REFRESH_AFTER_MS + 1, now)).toBe(false);
    expect(shouldRefreshOnReturn(now - RETURN_REFRESH_AFTER_MS, now)).toBe(true);
  });

  it("defaults to 15 minutes", () => {
    expect(RETURN_REFRESH_AFTER_MS).toBe(15 * 60 * 1000);
    expect(shouldRefreshOnReturn(now - 14 * 60 * 1000, now)).toBe(false);
    expect(shouldRefreshOnReturn(now - 16 * 60 * 1000, now)).toBe(true);
  });
});

describe("autoSyncMessage", () => {
  it("stays quiet without news", () => {
    expect(autoSyncMessage(null)).toBeNull();
    expect(autoSyncMessage({ added: 0 })).toBeNull();
  });

  it("counts new transactions", () => {
    expect(autoSyncMessage({ added: 1 })).toBe("1 neuer Umsatz");
    expect(autoSyncMessage({ added: 12 })).toBe("12 neue Umsätze");
  });
});
