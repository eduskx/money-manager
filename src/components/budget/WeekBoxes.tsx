import { formatEuro, formatEuroWhole } from "@/lib/format";
import { earlierWeeksOver, type PlannedWeek, type WeekPlan } from "@/lib/week-plan";
import { cx } from "@/components/ui";

/**
 * The weeks of a weekly Richtwert in the running month (Edu's pick C,
 * 2026-12-22): one box per week, dark = spent, light = set aside. Each box
 * shows spent plus reserved, so the boxes add up to the two sums below.
 */
export function WeekBoxes({ plan }: { plan: WeekPlan }) {
  const notes = weekNotes(plan);
  return (
    <section aria-label="Wochen in diesem Monat" className="mx-1 mt-5">
      <ol className="flex gap-1.5">
        {plan.weeks.map((week) => (
          <WeekBox key={week.from} week={week} />
        ))}
      </ol>
      <div className="mt-3.5 flex flex-wrap justify-between gap-x-3 gap-y-1 text-[13px] tabular-nums">
        <span className="flex items-center gap-1.5 text-muted">
          <i aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-accent" />
          {formatEuro(plan.spent)} ausgegeben
        </span>
        <span className="flex items-center gap-1.5 font-semibold">
          <i aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-accent/40" />
          {formatEuro(plan.reserved)} reserviert
        </span>
      </div>
      {notes.length > 0 && (
        <p className="mt-3.5 rounded-tile bg-accent/12 px-4 py-3 text-callout leading-snug tabular-nums">
          {notes.join(" ")}
        </p>
      )}
    </section>
  );
}

function WeekBox({ week }: { week: PlannedWeek }) {
  const light = week.reserved > 0 || week.state === "next";
  const days = week.from === week.to ? `${week.from}.` : `${week.from}.–${week.to}.`;
  const parts = [
    `${days}${week.state === "now" ? ", diese Woche" : ""}:`,
    week.spent !== 0 || week.reserved === 0 ? `${formatEuro(week.spent)} ausgegeben` : null,
    week.reserved > 0 ? `${formatEuro(week.reserved)} reserviert` : null,
  ].filter(Boolean);
  return (
    <li
      aria-current={week.state === "now" ? "date" : undefined}
      className={cx(
        "min-w-0 flex-1 rounded-tile py-2.5 text-center tabular-nums",
        light ? "bg-accent/15 text-ink" : "bg-accent text-on-accent",
        week.state === "now" && "ring-2 ring-accent ring-offset-2 ring-offset-surface",
      )}
    >
      <span className="sr-only">{parts.join(" ")}</span>
      <span aria-hidden className="block text-[11px] leading-tight whitespace-nowrap">
        {days}
      </span>
      <span aria-hidden className="mt-0.5 block text-[15px] font-bold whitespace-nowrap">
        {formatEuroWhole(week.spent + week.reserved)}
      </span>
    </li>
  );
}

/** What the boxes can't say: the rest of this week, and that dear weeks before took nothing away. */
function weekNotes(plan: WeekPlan): string[] {
  const now = plan.weeks.find((w) => w.state === "now" && w.owned);
  const notes: string[] = [];
  if (now && now.spent > 0) {
    notes.push(
      now.reserved > 0
        ? `Für diese Woche sind noch ${formatEuro(now.reserved)} reserviert.`
        : `Die ${formatEuroWhole(plan.weekly)} für diese Woche sind aufgebraucht.`,
    );
  }
  if (plan.reserved > 0 && earlierWeeksOver(plan)) {
    notes.push(
      `Bisher war es mehr als ${formatEuroWhole(plan.weekly)} pro Woche. Die nächsten Wochen bleiben trotzdem reserviert.`,
    );
  }
  return notes;
}
