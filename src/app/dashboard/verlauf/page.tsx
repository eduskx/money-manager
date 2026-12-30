import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { averageCount, buildOverview, categoryBreakdown, isWeekRange } from "@/lib/analytics";
import { loadPlanCategories, loadSpendRows } from "@/lib/analytics-db";
import { berlinToday } from "@/lib/entry-pill";
import { formatEuroWhole } from "@/lib/format";
import { getActiveHousehold } from "@/lib/household";
import { isMonthAfter, maxSelectableMonth } from "@/lib/month";
import { loadMonthKeys } from "@/lib/month-chain";
import { parseMonthParams } from "@/lib/month-params";
import { IconChart } from "@/components/icons";
import {
  CategoryTrendList,
  HighlightCard,
  MerchantList,
  MoreLink,
  StackedBars,
  StackLegend,
} from "@/components/analytics/History";
import { RangePicker } from "@/components/analytics/RangePicker";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { Card } from "@/components/ui";

import { parseRange, rangeHrefs, rangeQuery, verlaufHref } from "./params";

const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long" });

// Verlauf tab (Edu's pick A, 2026-12-18): spending per category over the
// last weeks or months (one filter), the category furthest above its average, and the
// merchants that take the money. A category opens its own page.
export default async function VerlaufPage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string; zeit?: string; monate?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const sp = await searchParams;
  const now = new Date();
  const range = parseRange(sp);
  const selected = parseMonthParams(sp, now);
  const max = maxSelectableMonth();
  if (isMonthAfter(selected.year, selected.month, max)) redirect(verlaufHref(max, undefined, range));

  const household = await getActiveHousehold(session.user.id);
  const today = berlinToday(now);
  const [rows, plan, monthKeys] = await Promise.all([
    loadSpendRows(household.id, today, selected),
    loadPlanCategories(household.id, selected),
    loadMonthKeys(household.id),
  ]);
  const o = buildOverview(rows, plan, today, selected, range);

  const weeks = isWeekRange(range);
  const lastPeriod = o.periods[o.periods.length - 1];
  const periodName = weeks
    ? o.selected.running
      ? "diese Woche"
      : `in KW ${lastPeriod.label}`
    : `im ${monthLong.format(new Date(Number(lastPeriod.key.slice(0, 4)), Number(lastPeriod.key.slice(5)) - 1))}`;
  // Months compare with every earlier month of the range since spending
  // started ("Ø Jul–Nov"), weeks with up to 4 weeks before.
  const from = Math.max(o.totals.findIndex((v) => v !== 0), 0);
  const before = o.periods.length - 2;
  const averageLabel = weeks
    ? `letzte ${averageCount(range)} Wochen`
    : from >= before
      ? o.periods[before]?.label ?? ""
      : `${o.periods[from].label}–${o.periods[before].label}`;
  const unit = weeks ? "pro Woche" : "im Monat";
  const empty = rows.length === 0;

  return (
    <div className="mx-auto max-w-[640px]">
      <AppHeader
        tool={
          !weeks && (
            <MonthChip
              year={selected.year}
              month={selected.month}
              today={{ year: now.getFullYear(), month: now.getMonth() + 1 }}
              maxYear={max.year}
              maxMonth={max.month}
              generatedKeys={monthKeys}
              keepQuery={rangeQuery(range)}
            />
          )
        }
      />
      <h1 className="mx-1 mt-6 text-title">Verlauf</h1>

      {empty ? (
        <Card padding="lg" className="mt-4 text-center">
          <span aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-sunken text-muted">
            <IconChart className="h-7 w-7" />
          </span>
          <h2 className="mt-4 text-section">Noch kein Verlauf</h2>
          <p className="mx-auto mt-1.5 max-w-xs text-callout text-muted">
            Sobald Umsätze einer Kategorie zugeordnet sind, siehst du hier, wofür dein Geld rausgeht.
          </p>
          <MoreLink href="/dashboard/umsaetze">Zu den Umsätzen</MoreLink>
        </Card>
      ) : (
        <>
          <Card padding="lg" className="pending-scope mt-4 rounded-[28px]">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-caption font-semibold tracking-[0.08em] text-muted uppercase">
                Ausgaben {periodName}
                {o.selected.running && !weeks && " · bisher"}
              </p>
              <RangePicker value={range} hrefs={rangeHrefs(selected)} />
            </div>
            <p className="mt-2 text-[44px] leading-none font-extrabold tracking-[-0.04em] tabular-nums">
              {formatEuroWhole(o.selected.total)}
            </p>
            {o.average !== null && (
              <p className="mt-2 text-callout text-muted tabular-nums">
                Ø {averageLabel} {formatEuroWhole(o.average)}
                {o.changePercent !== null && (
                  <span className={o.changePercent > 0 ? "font-bold text-warning" : "font-bold text-positive"}>
                    {" · "}
                    {o.changePercent > 0 ? `+${o.changePercent}` : `−${-o.changePercent}`} %
                  </span>
                )}
              </p>
            )}
            <StackedBars
              periods={o.periods}
              stacks={o.stacks}
              totals={o.totals}
              average={o.average}
              caption={weeks ? "Ausgaben je Woche" : "Ausgaben je Monat"}
            />
            {o.stacks.length > 1 && <StackLegend names={o.stacks.map((s) => s.name)} />}
          </Card>

          {o.highlight && (
            <HighlightCard
              highlight={o.highlight}
              unit={unit}
              href={verlaufHref(selected, o.highlight.name, range)}
            />
          )}

          <section aria-label="Kategorien" className="mt-8">
            <CategoryTrendList
              categories={o.categories}
              averageLabel={averageLabel}
              href={(c) => verlaufHref(selected, c.name, range)}
            />
          </section>

          {o.merchants.length > 0 && (
            <section aria-labelledby="top-merchants" className="mt-8">
              <div className="mx-1 mb-3 flex items-baseline justify-between gap-3">
                <h2 id="top-merchants" className="text-caption font-semibold tracking-[0.08em] text-muted uppercase">
                  Top-Händler {periodName}
                </h2>
                <span className="shrink-0 text-caption text-muted">ohne Fixkosten</span>
              </div>
              <MerchantList merchants={o.merchants} detail={(m) => categoryBreakdown(m.categories ?? [])} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
