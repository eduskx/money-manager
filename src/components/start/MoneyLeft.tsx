import Link from "next/link";

import { formatEuro, formatEuroWhole } from "@/lib/format";
import type { MoneyLeftBar, StartRow } from "@/lib/start-rows";
import { cx, focusRing } from "@/components/ui";

import { StartColumnRow } from "./StartColumnRow";

/**
 * The hero card of Start (Edu's pick, 2026-12-18): what really stays this
 * month on the accent color, with the device's card pattern behind it
 * (`.hero-card`, Profil > Muster der Karte), the per-day amount, one bar
 * over the income and the share that stays free.
 */
export function MoneyLeftHero({
  label,
  free,
  income,
  percent,
  perPeriod,
  daysLeft,
  bar,
  account,
}: {
  label: string;
  free: number;
  income: number;
  percent: number | null;
  perPeriod: { amount: number; unit: "Tag" | "Woche" } | null;
  daysLeft: number | null;
  bar: MoneyLeftBar;
  /** Counted from the account balance: shown instead of the income line. */
  account?: { balance: number; open: number };
}) {
  const over = free < 0;
  const [euros, cents] = formatEuro(Math.abs(free)).split(",");
  const total = bar.fixed + bar.estimates + bar.reserves + bar.free;
  const segments = [
    { key: "fixed", value: bar.fixed, className: "opacity-95" },
    { key: "estimates", value: bar.estimates, className: "opacity-60" },
    { key: "reserves", value: bar.reserves, className: "opacity-35" },
    { key: "free", value: bar.free, className: "opacity-15" },
  ].filter((s) => s.value > 0);

  return (
    <section
      aria-label="Monat auf einen Blick"
      className="hero-card relative overflow-hidden rounded-[32px] bg-accent px-6 pt-6 pb-5 text-on-accent"
    >
      <p className="text-caption font-semibold tracking-[0.08em] uppercase opacity-80">
        {over ? "Über Plan" : label}
      </p>
      <p className="mt-3 text-[64px] leading-none font-extrabold tracking-[-0.045em] tabular-nums">
        {over && "−"}
        {euros}
        <span className="text-[30px] tracking-[-0.02em] opacity-70">
          ,{cents}
        </span>
      </p>
      {(perPeriod || daysLeft !== null) && !over && (
        <p className="mt-3 text-callout opacity-90 tabular-nums">
          {perPeriod &&
            `≈ ${formatEuro(perPeriod.amount)} pro ${perPeriod.unit}`}
          {perPeriod && daysLeft !== null && " · "}
          {daysLeft !== null &&
            (daysLeft === 1 ? "noch 1 Tag" : `noch ${daysLeft} Tage`)}
        </p>
      )}
      {total > 0 && (
        <div aria-hidden className="mt-6 flex h-2 gap-[3px]">
          {segments.map((s) => (
            <i
              key={s.key}
              className={cx("block rounded-full bg-on-accent", s.className)}
              style={{ flexGrow: s.value }}
            />
          ))}
        </div>
      )}
      {account ? (
        <p className="mt-2.5 text-caption tabular-nums opacity-85">
          Auf dem Konto {formatEuro(account.balance)} · noch offen{" "}
          {formatEuro(account.open)}
        </p>
      ) : (
        <div className="mt-2.5 flex items-baseline justify-between gap-3 text-caption tabular-nums">
          <span className="opacity-85">von {formatEuro(income)} Einnahmen</span>
          {percent !== null && (
            <span className="text-callout font-bold">{percent} % übrig</span>
          )}
        </div>
      )}
    </section>
  );
}

const DEFAULT_ICON: Record<StartRow["kind"], string> = {
  fixed: "🔒",
  estimate: "≈",
  reserve: "🐷",
};

const ROW_CLASS = cx(
  "-mx-2 flex min-w-0 items-center gap-3.5 rounded-field px-2 py-5 hover:bg-sunken/60",
  focusRing,
);

type RowSheet = Parameters<typeof StartColumnRow>[0]["sheet"];

/**
 * One row per category plus the Rücklagen: what each takes from the month.
 * A category with `sheet` opens its sheet right on Start (L4); the others
 * link to Budget.
 */
export function MoneyLeftRows({
  rows,
  href,
  sheet,
  showOpen = false,
}: {
  rows: StartRow[];
  href: (row: StartRow) => string;
  sheet?: (row: StartRow) => RowSheet | null;
  /** Right column = what still goes out ("138,69 € offen") instead of what the row takes. */
  showOpen?: boolean;
}) {
  return (
    <ul className="rounded-[28px] bg-surface px-5 py-1.5">
      {rows.map((row) => {
        const props = sheet?.(row);
        const content = <RowContent row={row} showOpen={showOpen} />;
        return (
          <li key={row.id} className="border-line not-first:border-t">
            {props ? (
              <StartColumnRow
                sheet={props}
                label={`${row.name}: ${row.detail}. Kategorie öffnen`}
                className={ROW_CLASS}
              >
                {content}
              </StartColumnRow>
            ) : (
              <Link href={href(row)} className={ROW_CLASS}>
                {content}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function RowContent({ row, showOpen }: { row: StartRow; showOpen: boolean }) {
  return (
    <>
      <span
        aria-hidden
        className={cx(
          "grid h-10 w-10 shrink-0 place-items-center rounded-full text-[18px]",
          row.kind === "estimate"
            ? "bg-accent/12 font-bold text-accent"
            : "bg-sunken",
        )}
      >
        {row.emoji ?? DEFAULT_ICON[row.kind]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold">
          {row.name}
        </span>
        <span className="block text-caption text-muted">
          {row.detail}
          {row.detail && row.warning && " · "}
          {row.warning && <span className="text-warning">{row.warning}</span>}
        </span>
      </span>
      {showOpen ? (
        <span
          className={cx(
            "shrink-0 text-body font-bold tabular-nums",
            row.open <= 0 && "text-muted",
          )}
        >
          {formatEuro(row.open)} offen
        </span>
      ) : (
        <span className="shrink-0 text-body font-bold tabular-nums">
          <span className="sr-only">
            {row.approximate ? "etwa " : ""}minus{" "}
          </span>
          <span aria-hidden>{row.approximate ? "≈ −" : "−"}</span>
          {row.approximate
            ? formatEuroWhole(row.amount)
            : formatEuro(row.amount)}
        </span>
      )}
    </>
  );
}

/** Shown under the hero once next month's salary is on the account. */
export function HeldIncomeNote({
  amount,
  monthName,
}: {
  amount: number;
  monthName: string;
}) {
  return (
    <p className="mt-4 flex items-start gap-3 rounded-[22px] bg-accent/12 px-4 py-3.5 text-callout">
      <span aria-hidden className="text-[20px] leading-none">
        💶
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">
          Dein Geld für {monthName} ist da
        </span>
        <span className="block text-muted tabular-nums">
          {formatEuro(amount)} zählen ab dem 1. {monthName} und stecken nicht in
          der Zahl oben.
        </span>
      </span>
    </p>
  );
}
