import { describe, expect, it } from "vitest";

import { MAX_SECTION_NAME, sectionEmojiToStore, sectionLabels, sectionNameToStore } from "./section-labels";

const none = { incomeName: null, incomeEmoji: null, reserveName: null, reserveEmoji: null };

describe("sectionLabels", () => {
  it("shows the standard names and emojis without own ones", () => {
    const labels = sectionLabels(none);
    expect(labels.INCOME).toEqual({ name: "Einnahmen", one: "Einnahme", emoji: "💶", ownEmoji: false });
    expect(labels.RUECKLAGE).toEqual({ name: "Rücklagen", one: "Rücklage", emoji: "🐷", ownEmoji: false });
  });

  it("uses an own name for the section and for a single booking", () => {
    const labels = sectionLabels({ ...none, incomeName: "Gehalt & Co.", reserveEmoji: "🏦" });
    expect(labels.INCOME).toMatchObject({ name: "Gehalt & Co.", one: "Gehalt & Co.", emoji: "💶" });
    expect(labels.RUECKLAGE).toMatchObject({ name: "Rücklagen", emoji: "🏦", ownEmoji: true });
  });
});

describe("sectionNameToStore", () => {
  it("trims, collapses spaces and limits the length", () => {
    expect(sectionNameToStore("INCOME", "  Mein   Geld ")).toBe("Mein Geld");
    expect(sectionNameToStore("INCOME", "x".repeat(99))).toHaveLength(MAX_SECTION_NAME);
  });

  it("goes back to the standard for an empty or the standard name", () => {
    expect(sectionNameToStore("INCOME", " ")).toBeNull();
    expect(sectionNameToStore("RUECKLAGE", "Rücklagen")).toBeNull();
    expect(sectionNameToStore("INCOME", "Rücklagen")).toBe("Rücklagen");
  });
});

describe("sectionEmojiToStore", () => {
  it("accepts one emoji, resets on empty, refuses the rest", () => {
    expect(sectionEmojiToStore("🏦")).toBe("🏦");
    expect(sectionEmojiToStore("")).toBeNull();
    expect(sectionEmojiToStore("ab")).toBeUndefined();
    expect(sectionEmojiToStore("🏦🐷")).toBeUndefined();
  });
});
