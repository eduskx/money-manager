import Link from "next/link";

import { createMonthPlan } from "@/lib/actions";
import { loadEmptyMonthOptions, type PlanPreview } from "@/lib/month";
import { buttonClasses } from "@/components/ui";

const monthName = new Intl.DateTimeFormat("de-DE", { month: "long" });
const monthYear = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });

const wholeEuro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** "2.450 € rein · 3 Kategorien · 1.498 € verplant": a glance, so whole euros. */
function summary(p: PlanPreview): string {
  const columns = p.columns === 1 ? "1 Kategorie" : `${p.columns} Kategorien`;
  return `${wholeEuro.format(p.income)} rein · ${columns} · ${wholeEuro.format(p.ausgaben)} verplant`;
}

/**
 * A month that has no plan yet: one far ahead, or a deleted one (the running
 * and the next month fill themselves, month-autofill.ts). One tap copies the
 * Monatsgrundlage, the source of every new month since T4 (Edu, 2026-12-22);
 * the previous month's plan is the second way. Browsing creates nothing.
 */
export async function EmptyMonthTile({
  householdId,
  year,
  month,
}: {
  householdId: string;
  year: number;
  month: number;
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
      <div className="flex min-h-[280px] min-w-0 flex-col items-center justify-center gap-3 rounded-card bg-surface p-6 text-center">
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

  return (
    <div className="flex min-h-[280px] min-w-0 flex-col items-center justify-center gap-2 rounded-card bg-surface p-6 text-center">
      <p className="text-body font-bold">{title} hat noch keinen Plan.</p>
      <form action={createMonthPlan} className="mt-2 flex w-full max-w-sm flex-col items-center gap-2">
        {hidden}
        <input type="hidden" name="source" value={standard ? "standard" : "previous"} />
        <button type="submit" className={buttonClasses({ size: "md", block: true })}>
          {standard ? "Monatsgrundlage übernehmen" : `Plan vom ${prevName} übernehmen`}
        </button>
        <p className="text-caption text-muted tabular-nums">{summary(standard ?? previous!)}</p>
      </form>
      {previous && standard && (
        <form action={createMonthPlan} className="mt-1">
          {hidden}
          <input type="hidden" name="source" value="previous" />
          <button type="submit" className={buttonClasses({ variant: "ghost", size: "sm" })}>
            Lieber den Plan vom {prevName} nehmen
          </button>
        </form>
      )}
      <p className="mt-1 max-w-xs text-caption text-faint">Du kannst danach alles ändern.</p>
    </div>
  );
}
