import { describe, expect, it } from "vitest";

import { DEFAULT_PALETTE, isPalette, paletteAttr, resolvePalette } from "./palette";
import { DEFAULT_PATTERN, isPattern, patternInitScript, PATTERNS } from "./patterns";

describe("resolvePalette", () => {
  it("keeps an offered world", () => {
    expect(resolvePalette("FJORD")).toBe("FJORD");
  });

  it("falls back to the default for null and retired worlds", () => {
    expect(resolvePalette(null)).toBe(DEFAULT_PALETTE);
    expect(resolvePalette("INDIGO")).toBe(DEFAULT_PALETTE);
    expect(resolvePalette("SAND")).toBe(DEFAULT_PALETTE);
  });

  it("refuses retired worlds as new choices", () => {
    expect(isPalette("SALBEI")).toBe(false);
    expect(isPalette("PFIRSICH")).toBe(true);
    expect(paletteAttr("LAVENDEL")).toBe("lavendel");
  });
});

describe("patterns", () => {
  it("offers ten patterns plus none", () => {
    expect(PATTERNS).toHaveLength(11);
    expect(PATTERNS[0]).toBe(DEFAULT_PATTERN);
  });

  it("validates stored values", () => {
    expect(isPattern("haeschen")).toBe(true);
    expect(isPattern("x")).toBe(false);
  });

  it("init script only applies known patterns", () => {
    const run = (stored: string | null) => {
      const attrs: Record<string, string> = {};
      const sandbox = {
        localStorage: { getItem: () => stored },
        document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } },
      };
      new Function("localStorage", "document", patternInitScript)(sandbox.localStorage, sandbox.document);
      return attrs["data-pattern"];
    };
    expect(run("karo")).toBe("karo");
    expect(run("ohne")).toBeUndefined();
    expect(run("evil")).toBeUndefined();
    expect(run(null)).toBeUndefined();
  });
});
