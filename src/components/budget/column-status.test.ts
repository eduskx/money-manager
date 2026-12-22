import { describe, expect, it } from "vitest";

import { columnStatus } from "./column-status";

// formatEuro uses a narrow no-break space before "€"; compare loosely.
const norm = (s: string | null) => s?.replace(/\s/g, " ") ?? null;

describe("columnStatus", () => {
  it("leads with what was spent, the plan and percent underneath", () => {
    const s = columnStatus({ plan: 350, actual: 191, income: 2800 });
    expect(norm(s.headline)).toBe("191,00 €");
    expect(norm(s.detail)).toBe("ausgegeben von 350,00 € · 55 %");
    expect(s.percent).toBe(55);
    expect(s.over).toBeNull();
  });

  it("says abgebucht for the Fixkosten", () => {
    const s = columnStatus({ plan: 699, actual: 699, income: 2800, fixed: true });
    expect(norm(s.detail)).toBe("von 699,00 € abgebucht · 100 %");
    expect(s.over).toBeNull();
  });

  it("shows the overspend as a pill, without a percent", () => {
    const s = columnStatus({ plan: 120, actual: 142, income: 2800 });
    expect(norm(s.over)).toBe("+22,00 € drüber");
    expect(norm(s.detail)).toBe("ausgegeben von 120,00 €");
    expect(norm(s.spoken)).toContain("22,00 € drüber");
  });

  it("shows only the spent amount without a plan, never a warning", () => {
    const spent = columnStatus({ plan: 0, actual: 158, income: 2800 });
    expect(norm(spent.headline)).toBe("158,00 €");
    expect(spent.detail).toBe("ausgegeben");
    expect(spent.percent).toBeNull();
    expect(spent.over).toBeNull();
    expect(spent.detailTone).toBe("text-muted");

    const empty = columnStatus({ plan: 0, actual: 0, income: 2800 });
    expect(empty.detail).toBe("noch nichts geplant");
    expect(empty.detailTone).toBe("text-faint");
  });

  it("shows the reserved weeks of a weekly Richtwert, never drüber", () => {
    const s = columnStatus({ plan: 300, actual: 330, reserved: 60, income: 2800 });
    expect(norm(s.detail)).toBe("ausgegeben");
    expect(norm(s.reserved)).toBe("60,00 € reserviert");
    expect(s.over).toBeNull();
    expect(norm(s.spoken)).toBe("330,00 € ausgegeben, 60,00 € reserviert");
    expect(columnStatus({ plan: 300, actual: 330, reserved: 0, income: 2800 }).reserved).toBeNull();
  });

  it("shows the plan and its share of income in the template", () => {
    const s = columnStatus({ plan: 700, income: 2800 });
    expect(norm(s.headline)).toBe("700,00 €");
    expect(s.detail).toBe("25 % der Einnahmen");
    expect(columnStatus({ plan: 700, income: 0 }).detail).toBe("0 % der Einnahmen");
  });
});
