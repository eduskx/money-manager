import Link from "next/link";

import { createMonthPlan } from "@/lib/actions";
import { formatEuroWhole } from "@/lib/format";
import { loadMonthPreview } from "@/lib/month";
import type { SectionLabels } from "@/lib/section-labels";
import { categoryIcon } from "@/components/budget/column-status";
import { SubmitButton } from "@/components/SubmitButton";
import { buttonClasses, cx } from "@/components/ui";

const monthName = new Intl.DateTimeFormat("de-DE", { month: "long" });
const dayMonth = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", timeZone: "UTC" });

/** Money that leaves: "−980 €", but a plain "0 €". */
const minus = (amount: number) => formatEuroWhole(-amount || 0).replace("-", "−");

/**
 * A month that has no plan yet: one far ahead, or a deleted one (the running
 * and the next month fill themselves, month-autofill.ts). Shows what the
 * Monatsgrundlage would put into it (Edu's pick B, 2026-12-23), one tap
 * creates it now. Browsing creates nothing.
 */
export async function EmptyMonthTile({
  householdId,
  labels,
  year,
  month,
  fillsOn,
}: {
  householdId: string;
  labels: SectionLabels;
  year: number;
  month: number;
  /** Day (YYYY-MM-DD) the app fills this month by itself, null = it won't. */
  fillsOn: string | null;
}) {
  const preview = await loadMonthPreview(householdId, year, month);
  const name = monthName.format(new Date(year, month - 1));

  const hidden = (
    <>
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="month" value={month} />
    </>
  );

  // Nothing to copy at all: the household was never set up (or wiped).
  if (!preview) {
    return (
      <div className="flex min-h-[280px] min-w-0 flex-col items-center justify-center gap-3 rounded-card bg-surface p-6 text-center">
        <p className="text-body font-bold">Dein {name} hat noch keinen Plan.</p>
        <Link href="/dashboard/einrichten" className={buttonClasses({ size: "lg" })}>
          Plan anlegen
        </Link>
        <form action={createMonthPlan}>
          {hidden}
          <SubmitButton className={buttonClasses({ variant: "ghost", size: "sm" })}>Leer starten</SubmitButton>
        </form>
      </div>
    );
  }

  const { columns, totals, copiedFrom } = preview;
  const source = copiedFrom
    ? `Mit dem Plan vom ${monthName.format(new Date(copiedFrom.year, copiedFrom.month - 1))}, denn deine Monatsgrundlage ist noch leer.`
    : "Mit allem aus deiner Monatsgrundlage.";

  return (
    <section className="mx-auto min-w-0 max-w-[560px] rounded-card bg-surface p-5">
      <h2 className="text-headline">So startet dein {name}</h2>
      <p className="mt-1 text-callout text-muted">
        {fillsOn ? `Füllt sich am ${dayMonth.format(new Date(`${fillsOn}T00:00:00Z`))} von selbst.` : source}
      </p>
      {fillsOn && copiedFrom && <p className="text-callout text-muted">{source}</p>}

      <dl className="mt-3.5 text-body tabular-nums">
        <Row icon={labels.INCOME.ownEmoji ? labels.INCOME.emoji : undefined} label={labels.INCOME.name} value={formatEuroWhole(totals.income).replace("-", "−")} />
        {columns.map((c, i) => (
          <Row key={i} icon={categoryIcon(c)} label={c.name} value={minus(c.plan)} />
        ))}
        {totals.ruecklagen !== 0 && <Row icon={labels.RUECKLAGE.emoji} label={labels.RUECKLAGE.name} value={minus(totals.ruecklagen)} />}
        <Row strong label="Bleibt" value={formatEuroWhole(totals.restbetrag).replace("-", "−")} />
      </dl>

      <form action={createMonthPlan} className="mt-3">
        {hidden}
        <SubmitButton className={buttonClasses({ size: "md", block: true })}>
          {fillsOn ? "Jetzt schon planen" : "Plan anlegen"}
        </SubmitButton>
      </form>
      <Link href="/dashboard/vorlage" className={cx(buttonClasses({ variant: "ghost", size: "md", block: true }), "mt-1")}>
        Monatsgrundlage {copiedFrom ? "ausfüllen" : "ändern"}
      </Link>
    </section>
  );
}

function Row({ icon, label, value, strong = false }: { icon?: string; label: string; value: string; strong?: boolean }) {
  return (
    <div className={cx("flex min-h-11 items-center gap-2 border-t border-line", strong ? "font-extrabold" : "font-semibold")}>
      <dt className="flex min-w-0 flex-1 items-center gap-2">
        {icon && (
          <span aria-hidden className="w-6 shrink-0 text-center">
            {icon}
          </span>
        )}
        <span className="truncate">{label}</span>
      </dt>
      <dd className={cx("shrink-0", !strong && "font-normal")}>{value}</dd>
    </div>
  );
}
