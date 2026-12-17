import { formatEuro } from "@/lib/format";

export type ColumnStatus = {
  /** Short status under the amounts, e.g. "140,88 € frei". */
  text: string;
  /** Text color role: muted, faint, or the soft warning amber (never red). */
  toneClass: string;
  /** Same tone when the status is the tile's main number: ink unless warning/faint. */
  headlineTone: string;
  /** Accessible name of the ring/bar. */
  ringLabel: string;
  /** Full sentence for screen readers, e.g. "976,98 € von 1.117,86 € ausgegeben". */
  spoken: string;
};

/**
 * What a budget column tile says about itself.
 *
 * Real month (`actual` set): plan vs actual, "x € frei" or "x € drüber".
 * Template (`actual` undefined): no actuals exist there, so the tile shows the
 * column's share of the income, like the share bar it replaces.
 */
export function columnStatus({
  plan,
  actual,
  income,
}: {
  plan: number;
  actual?: number;
  income: number;
}): ColumnStatus {
  if (actual === undefined) {
    const share = income > 0 ? Math.round((plan / income) * 100) : 0;
    return {
      text: `${share} % der Einnahmen`,
      toneClass: "text-muted",
      headlineTone: "text-ink",
      ringLabel: "Anteil an den Einnahmen",
      spoken: `Plan ${formatEuro(plan)}, ${share} % der Einnahmen`,
    };
  }

  const spoken = `${formatEuro(actual)} von ${formatEuro(plan)} ausgegeben`;
  if (plan <= 0) {
    return {
      text: actual > 0 ? `${formatEuro(actual)} ohne Plan` : "Noch kein Plan",
      toneClass: actual > 0 ? "text-warning" : "text-faint",
      headlineTone: actual > 0 ? "text-warning" : "text-faint",
      ringLabel: "Ausgegeben vom Plan",
      spoken,
    };
  }
  if (actual > plan) {
    return {
      text: `${formatEuro(actual - plan)} drüber`,
      toneClass: "text-warning",
      headlineTone: "text-warning",
      ringLabel: "Ausgegeben vom Plan",
      spoken,
    };
  }
  return {
    text: `${formatEuro(plan - actual)} frei`,
    toneClass: "text-muted",
    headlineTone: "text-ink",
    ringLabel: "Ausgegeben vom Plan",
    spoken,
  };
}
