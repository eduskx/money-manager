import Link from "next/link";

import type { CategoryTrend, Highlight, MerchantShare, Period } from "@/lib/analytics";
import { merchantHref } from "@/lib/merchant-links";
import { formatEuroWhole } from "@/lib/format";
import { IconChevronRight } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

// Building blocks of the "Verlauf" tab (Edu's pick A + C, 2026-12-18).
// Server components: the charts are plain boxes and SVG, no chart library
// and no client JavaScript. Category colors are steps of the accent, so
// every color world works without own values.

/** Accent strength per category, in plan order (the first is the biggest). */
const STEPS = ["opacity-100", "opacity-70", "opacity-50", "opacity-30", "opacity-15"];
export const stepOf = (index: number) => STEPS[Math.min(index, STEPS.length - 1)];

/**
 * More than 8 bars (the 12-month range) don't fit a phone with full month
 * names: tighter gaps and one letter per month, like the calendar apps.
 * The figure caption keeps the full names for screen readers.
 */
export const isDense = (periods: Period[]) => periods.length > 8;
export const barLabel = (p: Period, dense: boolean) => (dense ? p.label.slice(0, 1) : p.label);

const signed = (percent: number) => (percent > 0 ? `+${percent} %` : percent < 0 ? `−${-percent} %` : "±0 %");

/** "Wochen | Monate" as links, so the choice lives in the URL. */
export function PeriodSwitch({
  value,
  hrefs,
}: {
  value: "wochen" | "monate";
  hrefs: { wochen: string; monate: string };
}) {
  const options = [
    { value: "wochen", label: "Wochen" },
    { value: "monate", label: "Monate" },
  ] as const;
  return (
    <nav aria-label="Zeitraum" className="flex rounded-field bg-sunken p-[3px]">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Link
            key={o.value}
            href={hrefs[o.value]}
            replace
            scroll={false}
            aria-current={selected ? "page" : undefined}
            className={cx(
              "flex min-h-11 flex-1 items-center justify-center rounded-[11px] text-callout font-bold",
              "transition-colors duration-(--motion-fast) ease-standard",
              focusRing,
              selected ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Bars per period, stacked by category, with the average as a dashed line.
 * The last bar (the selected period) is outlined; a running one is lighter
 * because it is not over yet.
 */
export function StackedBars({
  periods,
  stacks,
  totals,
  average,
  caption,
}: {
  periods: Period[];
  stacks: { key: string; name: string; values: number[] }[];
  totals: number[];
  average: number | null;
  caption: string;
}) {
  const max = Math.max(...totals, average ?? 0, 1);
  const dense = isDense(periods);
  return (
    <figure className="mt-6">
      <figcaption className="sr-only">
        {caption}: {periods.map((p, i) => `${p.label} ${formatEuroWhole(totals[i])}`).join(", ")}
      </figcaption>
      <div aria-hidden className={cx("relative flex h-40 items-end", dense ? "gap-1" : "gap-2")}>
        {average !== null && average > 0 && (
          <i
            className="absolute inset-x-0 z-10 block border-t-2 border-dashed border-ink/35"
            style={{ bottom: `${(average / max) * 100}%` }}
          />
        )}
        {periods.map((p, i) => {
          const last = i === periods.length - 1;
          return (
            <div
              key={p.key}
              className={cx(
                "flex h-full min-w-0 flex-1 flex-col justify-end rounded-[12px] p-[3px]",
                last && "ring-2 ring-accent",
              )}
            >
              <div
                className={cx("flex flex-col-reverse overflow-hidden rounded-[9px]", p.running && "opacity-60")}
                style={{ height: `${(totals[i] / max) * 100}%` }}
              >
                {stacks.map((s, k) =>
                  s.values[i] > 0 ? (
                    <i
                      key={s.key}
                      className={cx("block bg-accent", stepOf(k))}
                      style={{ flexGrow: s.values[i], flexBasis: 0 }}
                    />
                  ) : null,
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div aria-hidden className={cx("mt-2 flex", dense ? "gap-1" : "gap-2")}>
        {periods.map((p, i) => (
          <span
            key={p.key}
            className={cx(
              "min-w-0 flex-1 text-center text-caption tabular-nums",
              i === periods.length - 1 ? "font-bold text-ink" : "text-muted",
            )}
          >
            {barLabel(p, dense)}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** Legend of the stacked bars: which accent step is which category. */
export function StackLegend({ names }: { names: string[] }) {
  return (
    <ul aria-hidden className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-caption text-muted">
      {names.map((name, i) => (
        <li key={name} className="flex min-w-0 items-center gap-1.5">
          <i className={cx("block h-2.5 w-2.5 shrink-0 rounded-[3px] bg-accent", stepOf(i))} />
          <span className="truncate">{name}</span>
        </li>
      ))}
    </ul>
  );
}

/** "Einkäufe +27 % über deinem Schnitt · vor allem REWE und Lieferando". */
export function HighlightCard({ highlight, unit, href }: { highlight: Highlight; unit: string; href: string }) {
  const merchants =
    highlight.merchants.length === 2
      ? `${highlight.merchants[0]} und ${highlight.merchants[1]}`
      : highlight.merchants[0];
  return (
    <Link
      href={href}
      className={cx(
        "mt-4 flex items-center gap-4 rounded-card bg-warning/15 p-5 text-ink",
        "transition-colors duration-(--motion-fast) ease-standard hover:bg-warning/25",
        focusRing,
      )}
    >
      <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface text-2xl">
        {highlight.emoji ?? (highlight.estimate ? "≈" : "🔒")}
      </span>
      <span className="min-w-0">
        <span className="block text-body font-bold">
          {highlight.name}: {highlight.percent} % mehr als sonst
        </span>
        <span className="mt-0.5 block text-callout text-muted tabular-nums">
          {formatEuroWhole(highlight.amount)} statt sonst etwa {formatEuroWhole(highlight.average)} {unit}
          {merchants && ` · vor allem ${merchants}`}
        </span>
      </span>
    </Link>
  );
}

/** A tiny line of a category's periods. */
function Sparkline({ values, tone }: { values: number[]; tone: string }) {
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(max - min, 1);
  const points = values
    .map((v, i) => `${(i / Math.max(values.length - 1, 1)) * 64 + 2},${26 - ((v - min) / span) * 22}`)
    .join(" ");
  return (
    <svg aria-hidden viewBox="0 0 68 28" preserveAspectRatio="none" className={cx("h-6 w-12 shrink-0", tone)}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** One row per category: amount, its average, trend and change. */
export function CategoryTrendList({
  categories,
  href,
  averageLabel,
}: {
  categories: CategoryTrend[];
  href: (c: CategoryTrend) => string;
  averageLabel: string;
}) {
  return (
    <ul className="mt-4 rounded-[28px] bg-surface px-5 py-1">
      {categories.map((c, i) => {
        const tone =
          c.changePercent === null || c.changePercent === 0
            ? "text-muted"
            : c.changePercent > 0
              ? "text-warning"
              : "text-positive";
        return (
          <li key={c.key} className={cx(i > 0 && "border-t border-line")}>
            <Link
              href={href(c)}
              className={cx("-mx-2 flex min-h-[76px] items-center gap-3 rounded-tile px-2 py-4", focusRing)}
            >
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-[18px]">
                {c.emoji ?? (c.estimate ? "≈" : "🔒")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-bold">{c.name}</span>
                <span className="block truncate text-callout text-muted tabular-nums">
                  {c.average === null ? "noch kein Schnitt" : `Ø ${formatEuroWhole(c.average)}`}
                  <span className="sr-only"> {averageLabel}</span>
                </span>
              </span>
              <Sparkline values={c.values} tone={c.changePercent !== null && c.changePercent > 0 ? "text-warning" : "text-accent"} />
              <span className="min-w-[64px] shrink-0 text-right tabular-nums">
                <span className="block text-body font-bold">{formatEuroWhole(c.amount)}</span>
                {c.changePercent !== null && (
                  <span className={cx("block text-callout font-semibold", tone)}>
                    <span className="sr-only">gegenüber dem Schnitt </span>
                    {signed(c.changePercent)}
                  </span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Merchants with a share bar, each leading to its own page (T5); `detail` is the line under each name. */
export function MerchantList({
  merchants,
  detail,
  showShare = false,
}: {
  merchants: MerchantShare[];
  detail: (m: MerchantShare) => string | null;
  showShare?: boolean;
}) {
  const max = Math.max(...merchants.map((m) => m.amount), 1);
  return (
    <ul className="rounded-[28px] bg-surface px-5 py-1">
      {merchants.map((m, i) => {
        const sub = detail(m);
        const content = (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-body font-bold">{m.name}</span>
              <span className="shrink-0 text-body font-bold tabular-nums">
                {formatEuroWhole(m.amount)}
                {showShare && <span className="ml-1.5 text-callout font-semibold text-muted">{m.share} %</span>}
                {m.page && <IconChevronRight aria-hidden className="-mr-1 ml-1 inline h-5 w-5 align-text-bottom text-faint" />}
              </span>
            </div>
            {sub && <p className="truncate text-callout text-muted tabular-nums">{sub}</p>}
            <div aria-hidden className="mt-2.5 h-2 overflow-hidden rounded-full bg-sunken">
              <i className="block h-full rounded-full bg-accent" style={{ width: `${(m.amount / max) * 100}%` }} />
            </div>
          </>
        );
        return (
          <li key={`${m.name}-${i}`} className={cx(i > 0 && "border-t border-line")}>
            {m.page ? (
              <Link
                href={merchantHref(m.page, "verlauf")}
                className={cx("-mx-2 block rounded-tile px-2 py-4 hover:bg-sunken/60", focusRing)}
              >
                {content}
              </Link>
            ) : (
              <div className="py-4">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Link row to the category page (used for the empty states). */
export function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cx("mt-3 inline-flex min-h-11 items-center gap-1 text-callout font-semibold text-accent", focusRing)}
    >
      {children}
      <IconChevronRight className="h-5 w-5" />
    </Link>
  );
}
