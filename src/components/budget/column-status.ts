import { formatEuro } from "@/lib/format";
import { FIXED_EMOJI } from "@/lib/emoji";
import { progress } from "@/lib/progress";

export type ColumnStatus = {
  /** The tile's main number: spent in a real month, the plan in the template. */
  headline: string;
  /** Small line under it, e.g. "ausgegeben von 350,00 € · 55 %". */
  detail: string;
  /** Text color role of `detail`: muted, or faint when there is nothing yet. */
  detailTone: string;
  /** Percent of the plan (or of the income in the template); null without a plan. */
  percent: number | null;
  /** "+22,00 € drüber" when spent is above an amount the user set, else null. */
  over: string | null;
  /** "120,00 € reserviert": a weekly Richtwert's coming weeks, else null. */
  reserved: string | null;
  /** Accessible name of the ring/bar. */
  ringLabel: string;
  /** Full sentence for screen readers, e.g. "191,00 € von 350,00 € ausgegeben". */
  spoken: string;
};

/**
 * What a budget column tile says about itself (S2, Edu's pick 2026-12-21).
 *
 * Real month (`actual` set): leads with what was spent ("abgebucht" for the
 * Fixkosten). With an amount set, "von y · x %" and, above it, a "+x € drüber"
 * pill: the only place the warning tone appears. Without an amount (a
 * Richtwert left empty) just "ausgegeben", no percent, no warning.
 * Weekly Richtwert in the running month (`reserved` set, Edu 2026-12-22):
 * spent, plus what the coming weeks still need. The ring is both together,
 * so there is no "drüber": every week has its own amount.
 * Template (`actual` undefined): the plan and its share of the income.
 */
export function columnStatus({
  plan,
  actual,
  income,
  fixed = false,
  reserved,
}: {
  plan: number;
  actual?: number;
  income: number;
  /** The locked Fixkosten category: money is "abgebucht", not "ausgegeben". */
  fixed?: boolean;
  /** Set aside for the coming weeks (`WeekPlan.reserved`). */
  reserved?: number;
}): ColumnStatus {
  if (actual === undefined) {
    const share = income > 0 ? Math.round((plan / income) * 100) : 0;
    return {
      headline: formatEuro(plan),
      detail: `${share} % der Einnahmen`,
      detailTone: "text-muted",
      percent: share,
      over: null,
      reserved: null,
      ringLabel: "Anteil an den Einnahmen",
      spoken: `Plan ${formatEuro(plan)}, ${share} % der Einnahmen`,
    };
  }

  const verb = fixed ? "abgebucht" : "ausgegeben";
  const headline = formatEuro(actual);
  if (reserved !== undefined) {
    const hint = reserved > 0 ? `${formatEuro(reserved)} reserviert` : null;
    return {
      headline,
      detail: verb,
      detailTone: "text-muted",
      percent: progress(actual, actual + reserved).percent,
      over: null,
      reserved: hint,
      ringLabel: "Ausgegeben, der Rest ist reserviert",
      spoken: `${formatEuro(actual)} ${verb}${hint ? `, ${hint}` : ""}`,
    };
  }
  if (plan <= 0) {
    return {
      headline,
      detail: actual > 0 ? verb : "noch nichts geplant",
      detailTone: actual > 0 ? "text-muted" : "text-faint",
      percent: null,
      over: null,
      reserved: null,
      ringLabel: fixed ? "Abgebucht" : "Ausgegeben",
      spoken: `${formatEuro(actual)} ${verb}`,
    };
  }

  const { percent } = progress(actual, plan);
  const isOver = actual > plan;
  const base = fixed ? `von ${formatEuro(plan)} abgebucht` : `ausgegeben von ${formatEuro(plan)}`;
  return {
    headline,
    // Over the plan the pill says it; a percent above 100 adds nothing.
    detail: isOver ? base : `${base} · ${percent} %`,
    detailTone: "text-muted",
    percent,
    over: isOver ? `+${formatEuro(actual - plan)} drüber` : null,
    reserved: null,
    ringLabel: fixed ? "Abgebucht vom Plan" : "Ausgegeben vom Plan",
    spoken: `${formatEuro(actual)} von ${formatEuro(plan)} ${verb}${isOver ? `, ${formatEuro(actual - plan)} drüber` : ""}`,
  };
}

/**
 * The sign of a category in its ring and on its bookings: its own emoji,
 * else a house for the Fixkosten (their lock sits beside the name), "≈" for a Richtwert, a label for the rest.
 */
export function categoryIcon(column: {
  emoji: string | null;
  fixed: boolean;
  budgetLimit: number | null;
}): string {
  return column.emoji ?? (column.fixed ? FIXED_EMOJI : column.budgetLimit !== null ? "≈" : "🏷️");
}
