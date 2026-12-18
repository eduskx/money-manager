import { describe, expect, it } from "vitest";

import { CATEGORY_EMOJIS, isSingleEmoji } from "./emoji";

describe("isSingleEmoji", () => {
  it("accepts one emoji, also with variation selectors and joiners", () => {
    expect(isSingleEmoji("🛒")).toBe(true);
    expect(isSingleEmoji("🛍️")).toBe(true);
    expect(isSingleEmoji("👩‍💻")).toBe(true);
  });

  it("rejects text, several emojis and empty input", () => {
    expect(isSingleEmoji("a")).toBe(false);
    expect(isSingleEmoji("🛒🛒")).toBe(false);
    expect(isSingleEmoji("🛒 x")).toBe(false);
    expect(isSingleEmoji("")).toBe(false);
  });

  it("accepts every offered choice", () => {
    expect(CATEGORY_EMOJIS.every(isSingleEmoji)).toBe(true);
  });
});
