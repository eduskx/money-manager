import Link from "next/link";

import { createMonthPlan } from "@/lib/actions";
import { loadEmptyMonthOptions, type PlanPreview } from "@/lib/month";
import { buttonClasses, cx, focusRing } from "@/components/ui";

const monthName = new Intl.DateTimeFormat("de-DE", { month: "long" });
const monthYear = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

const wholeEuro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** "2.450 € rein · 3 Kategorien · 1.498 € verplant": a glance, so whole euros. */
function summary(p: PlanPreview): string {
  const columns = p.columns === 1 ? "1 Kategorie" : `${p.columns} Kategorien`;
  return `${wholeEuro.format(p.income)} rein · ${columns} · ${wholeEuro.format(p.ausgaben)} verplant`;
}

/**
 * A month that has no plan yet (never created, or deleted). One tap copies
 * the previous month's plan; the standard plan is the second way, for a gap
 * or a fresh start. Months are never created by just browsing.
 *
 * Dashed like every "nothing here yet" tile of the app.
 */
export async function EmptyMonthTile({
  householdId,
  year,
  month,
  variant = "A",
}: {
  householdId: string;
  year: number;
  month: number;
  variant?: "A" | "B";
}) {
  const { previous, standard } = await loadEmptyMonthOptions(householdId, year, month);
  const title = monthYear.format(new Date(year, month - 1));
  const prevName = previous ? monthName.format(new Date(previous.year, previous.month - 1)) : null;

  const hidden = (
    <>
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="month" value={month} />
    </>
  );

  // Nothing to copy at all: the household was never set up (or wiped).
  if (!previous && !standard) {
    return (
      <div className="flex min-h-[280px] min-w-0 flex-col items-center justify-center gap-3 rounded-card border-[1.5px] border-dashed border-ink p-6 text-center">
        <p className="text-body font-bold">{title} hat noch keinen Plan.</p>
        <Link href="/dashboard/einrichten" className={buttonClasses({ size: "lg" })}>
          Plan anlegen
        </Link>
        <form action={createMonthPlan}>
          {hidden}
          <input type="hidden" name="source" value="standard" />
          <button type="submit" className={buttonClasses({ variant: "ghost", size: "sm" })}>
            Leer starten
          </button>
        </form>
      </div>
    );
  }

  if (variant === "B") {
    return (
      <div className="min-w-0 rounded-card border-[1.5px] border-dashed border-ink p-4">
        <p className="px-1 text-body font-bold">{title} hat noch keinen Plan.</p>
        <p className="mt-0.5 px-1 text-callout text-muted">Womit willst du starten?</p>
        <div className="mt-3 flex flex-col gap-2">
          {previous && (
            <ChoiceCard title={`Wie ${prevName}`} detail={summary(previous)} recommended year={year} month={month} source="previous" />
          )}
          {standard && (
            <ChoiceCard title="Standardplan" detail={summary(standard)} year={year} month={month} source="standard" />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[280px] min-w-0 flex-col items-center justify-center gap-2 rounded-card border-[1.5px] border-dashed border-ink p-6 text-center">
      <p className="text-body font-bold">{title} hat noch keinen Plan.</p>
      <form action={createMonthPlan} className="mt-2 flex w-full max-w-sm flex-col items-center gap-2">
        {hidden}
        <input type="hidden" name="source" value={previous ? "previous" : "standard"} />
        <button type="submit" className={buttonClasses({ size: "md", block: true })}>
          {previous ? `Plan von ${prevName} übernehmen` : "Standardplan übernehmen"}
        </button>
        <p className="text-caption text-muted tabular-nums">{summary(previous ?? standard!)}</p>
      </form>
      {previous && standard && (
        <form action={createMonthPlan} className="mt-1">
          {hidden}
          <input type="hidden" name="source" value="standard" />
          <button type="submit" className={buttonClasses({ variant: "ghost", size: "sm" })}>
            Lieber mit dem Standardplan starten
          </button>
        </form>
      )}
      <p className="mt-1 max-w-xs text-caption text-faint">Danach passt du den Monat frei an.</p>
    </div>
  );
}

function ChoiceCard({
  title,
  detail,
  recommended = false,
  year,
  month,
  source,
}: {
  title: string;
  detail: string;
  recommended?: boolean;
  year: number;
  month: number;
  source: "previous" | "standard";
}) {
  return (
    <form action={createMonthPlan}>
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="source" value={source} />
      <button
        type="submit"
        className={cx(
          "flex min-h-16 w-full min-w-0 items-center gap-3 rounded-tile px-4 py-3 text-left",
          "transition-colors duration-(--motion-fast) ease-standard",
          recommended ? "bg-accent text-on-accent hover:opacity-90" : "bg-surface hover:bg-sunken",
          focusRing,
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-body font-bold">{title}</span>
          <span className={cx("block truncate text-caption tabular-nums", recommended ? "opacity-85" : "text-muted")}>
            {detail}
          </span>
        </span>
        <span aria-hidden className="text-headline">›</span>
      </button>
    </form>
  );
}
