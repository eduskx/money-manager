import { describe, expect, it } from "vitest";

import { columnStatus } from "./column-status";

// formatEuro uses a narrow no-break space before "€"; compare loosely.
const norm = (s: string) => s.replace(/\s/g, " ");

describe("columnStatus", () => {
  it("shows what is left when under plan", () => {
    const s = columnStatus({ plan: 380, actual: 115.7, income: 2800 });
    expect(norm(s.text)).toBe("264,30 € frei");
    expect(s.toneClass).toBe("text-muted");
    // As the tile's main number it reads in ink, not muted.
    expect(s.headlineTone).toBe("text-ink");
  });

  it("shows the overspend in warning amber, never red", () => {
    const s = columnStatus({ plan: 250, actual: 268.4, income: 2800 });
    expect(norm(s.text)).toBe("18,40 € drüber");
    expect(s.toneClass).toBe("text-warning");
    expect(s.headlineTone).toBe("text-warning");
  });

  it("handles a column without a plan", () => {
    expect(columnStatus({ plan: 0, actual: 0, income: 2800 }).text).toBe(
      "Noch kein Plan",
    );
    const spent = columnStatus({ plan: 0, actual: 12, income: 2800 });
    expect(norm(spent.text)).toBe("12,00 € ohne Plan");
    expect(spent.toneClass).toBe("text-warning");
  });

  it("shows the share of income in the template (no actuals)", () => {
    expect(columnStatus({ plan: 700, income: 2800 }).text).toBe(
      "25 % der Einnahmen",
    );
    expect(columnStatus({ plan: 700, income: 0 }).text).toBe(
      "0 % der Einnahmen",
    );
  });
});
