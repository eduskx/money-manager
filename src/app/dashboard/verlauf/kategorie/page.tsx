import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { buildCategoryDetail, categoryKey, HISTORY_RANGES, type HistoryRange } from "@/lib/analytics";
import { loadPlanCategories, loadSpendRows } from "@/lib/analytics-db";
import { berlinToday } from "@/lib/entry-pill";
import { formatEuroWhole } from "@/lib/format";
import { getActiveHousehold } from "@/lib/household";
import { parseMonthParams } from "@/lib/month-params";
import { CategoryBars } from "@/components/analytics/CategoryBars";
import { MerchantList, PeriodSwitch } from "@/components/analytics/History";
import { RangePicker } from "@/components/analytics/RangePicker";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { Card } from "@/components/ui";

import { parseMode, parseRange, verlaufHref } from "../params";

// One category over time (Edu's pick C, 2026-12-18): its weeks or months
// against the Richtwert, and the merchants it goes to.
export default async function VerlaufKategoriePage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string; zeit?: string; name?: string; monate?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const sp = await searchParams;
  const name = sp.name?.trim();
  if (!name) notFound();
  const now = new Date();
  const mode = parseMode(sp.zeit);
  const range = parseRange(sp.monate);
  const selected = parseMonthParams(sp, now);
  const household = await getActiveHousehold(session.user.id);
  const today = berlinToday(now);
  const [rows, plan] = await Promise.all([
    loadSpendRows(household.id, today, selected),
    loadPlanCategories(household.id, selected),
  ]);
  const info = plan.find((c) => categoryKey(c.name) === categoryKey(name)) ?? {
    name,
    emoji: null,
    monthlyEstimate: null,
    weeklyEstimate: null,
  };
  const d = buildCategoryDetail(mode, rows, info, today, selected, range);

  const weeks = mode === "wochen";
  const span = weeks ? `letzte ${d.periods.length} Wochen` : `letzte ${d.periods.length} Monate`;
  const unit = weeks ? "pro Woche" : "pro Monat";
  const hrefs = {
    wochen: verlaufHref("wochen", selected, info.name),
    monate: verlaufHref("monate", selected, info.name, range),
  };
  const rangeHrefs = Object.fromEntries(
    HISTORY_RANGES.map((r) => [r, verlaufHref("monate", selected, info.name, r)]),
  ) as Record<HistoryRange, string>;

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader
        backHref={verlaufHref(mode, selected, undefined, range)}
        backLabel="Verlauf"
        title={
          <span className="flex items-center gap-3">
            <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface text-2xl">
              {d.emoji ?? (d.isEstimate ? "≈" : "🔒")}
            </span>
            {d.name}
          </span>
        }
      />
      <div className="mt-5">
        <PeriodSwitch value={mode} hrefs={hrefs} />
      </div>

      <Card padding="lg" className="mt-4 rounded-[28px]">
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-caption font-semibold tracking-[0.08em] text-muted uppercase">{span}</p>
          {!weeks && <RangePicker value={range} hrefs={rangeHrefs} />}
        </div>
        {d.average !== null ? (
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2 tabular-nums">
            <span className="text-[44px] leading-none font-extrabold tracking-[-0.04em]">
              Ø {formatEuroWhole(d.average)}
            </span>
            <span className="text-callout text-muted">
              {unit}
              {d.estimate !== null && ` · Richtwert ${formatEuroWhole(d.estimate)}`}
            </span>
          </p>
        ) : (
          <p className="mt-2 text-callout text-muted">Für einen Durchschnitt sind es noch zu wenige Umsätze.</p>
        )}
        <CategoryBars periods={d.periods} values={d.values} estimate={d.estimate} unit={unit} />
      </Card>

      {d.merchants.length > 0 && (
        <section aria-labelledby="merchants" className="mt-8">
          <h2 id="merchants" className="mx-1 mb-3 text-caption font-semibold tracking-[0.08em] text-muted uppercase">
            Wo das Geld hingeht · {span}
          </h2>
          <MerchantList
            merchants={d.merchants}
            showShare
            detail={(m) => (m.perPeriod !== undefined ? `Ø ${formatEuroWhole(m.perPeriod)} ${unit}` : null)}
          />
        </section>
      )}
    </div>
  );
}
