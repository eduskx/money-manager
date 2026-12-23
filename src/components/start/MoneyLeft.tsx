import type { ReactNode } from "react";

import { formatEuro } from "@/lib/format";
import type { MoneyLeftBar } from "@/lib/start-rows";
import { cx } from "@/components/ui";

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
  children,
}: {
  label: string;
  free: number;
  income: number;
  percent: number | null;
  perPeriod: { amount: number; unit: "Tag" | "Woche" } | null;
  daysLeft: number | null;
  bar: MoneyLeftBar;
  /** Counted from the account balance: shown instead of the income line. */
  account?: { balance: number };
  /** The "x € gehen noch raus" button (`StillToGoButton`). */
  children?: ReactNode;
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
        {over ? "Im Minus" : label}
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
          {formatEuro(account.balance)} auf dem Konto
          {!children && " · nichts geht mehr raus"}
        </p>
      ) : (
        <div className="mt-2.5 flex items-baseline justify-between gap-3 text-caption tabular-nums">
          <span className="opacity-85">von {formatEuro(income)} Einnahmen</span>
          {percent !== null && (
            <span className="text-callout font-bold">{percent} % übrig</span>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

/** Shown under the hero once next month's salary is on the account. */
export function HeldIncomeNote({
  emoji,
  amount,
  monthName,
}: {
  /** The household's emoji of Einnahmen. */
  emoji: string;
  amount: number;
  monthName: string;
}) {
  return (
    <p className="mt-4 flex items-start gap-3 rounded-[22px] bg-accent/12 px-4 py-3.5 text-callout">
      <span aria-hidden className="text-[20px] leading-none">
        {emoji}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">
          Dein Geld für {monthName} ist da
        </span>
        <span className="block text-muted tabular-nums">
          {formatEuro(amount)} sind für {monthName} und oben noch nicht mitgezählt.
        </span>
      </span>
    </p>
  );
}
