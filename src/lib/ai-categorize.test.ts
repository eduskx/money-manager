import { describe, expect, it } from "vitest";

import { aiConfig, buildPrompt, DEFAULT_MODEL, parseAnswers } from "./ai-categorize";

describe("aiConfig", () => {
  it("is off without a key", () => {
    expect(aiConfig({})).toBeNull();
    expect(aiConfig({ ANTHROPIC_API_KEY: "  " })).toBeNull();
  });

  it("reads model and allowlist", () => {
    const config = aiConfig({ ANTHROPIC_API_KEY: "k", AI_CATEGORIZE_EMAILS: " Edu@Example.org, b@x.de " });
    expect(config?.model).toBe(DEFAULT_MODEL);
    expect([...(config?.allowedEmails ?? [])]).toEqual(["edu@example.org", "b@x.de"]);
    expect(aiConfig({ ANTHROPIC_API_KEY: "k", AI_CATEGORIZE_MODEL: "claude-haiku-5-5" })?.model).toBe(
      "claude-haiku-5-5",
    );
  });
});

describe("buildPrompt", () => {
  it("holds only merchant and column names", () => {
    const prompt = buildPrompt(["REWE", "Kiosk"], ["Essen", "Abos"]);
    expect(prompt).toContain('"Essen", "Abos"');
    expect(prompt).toContain("0: REWE");
    expect(prompt).toContain("1: Kiosk");
  });
});

describe("parseAnswers", () => {
  const columns = ["Essen", "Abos"];

  it("keeps answers that name a real column, ignoring case", () => {
    const result = parseAnswers(
      { assignments: [{ i: 0, column: "essen" }, { i: 1, column: null }] },
      2,
      columns,
    );
    expect(result).toEqual(
      new Map([
        [0, "Essen"],
        [1, null],
      ]),
    );
  });

  it("drops invented columns, bad indexes and duplicates", () => {
    const result = parseAnswers(
      {
        assignments: [
          { i: 0, column: "Shopping" },
          { i: 5, column: "Essen" },
          { i: -1, column: "Essen" },
          { i: 1, column: "Abos" },
          { i: 1, column: "Essen" },
        ],
      },
      2,
      columns,
    );
    expect(result).toEqual(
      new Map([
        [0, null],
        [1, "Abos"],
      ]),
    );
  });

  it("handles a missing answer", () => {
    expect(parseAnswers(null, 3, columns).size).toBe(0);
  });
});
