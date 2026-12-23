import Link from "next/link";

import { formatEuro } from "@/lib/format";
import type { InstallmentOverview } from "@/lib/installments";
import { STANDARD_INSTALLMENT_EMOJI } from "@/lib/section-labels";
import { IconChevronRight } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

/**
 * The Raten row under the Einnahmen and Rücklagen tiles; it opens the page
 * with all Raten (Edu's pick A, 2026-12-23). In the Monatsgrundlage too,
 * where running Raten count like any monthly entry. It stays without Raten,
 * else nobody finds them.
 */
export function InstallmentsRow({
  overview: { running, upcoming, monthTotal, remainingTotal },
  emoji,
  monthName,
  className,
}: {
  overview: InstallmentOverview;
  /** The household's own emoji, null = the standard one. */
  emoji: string | null;
  /** Null in the Monatsgrundlage. */
  monthName: string | null;
  className?: string;
}) {
  const verb = running === 1 ? " läuft" : " laufen";
  const title =
    running === 0 ? "Raten" : `${running === 1 ? "1 Rate" : `${running} Raten`}${monthName ? verb : ""}`;
  const detail =
    running > 0
      ? monthName
        ? `${formatEuro(monthTotal)} im ${monthName}`
        : `${formatEuro(monthTotal)} pro Monat · noch ${formatEuro(remainingTotal)} offen`
      : upcoming > 0
        ? `${upcoming === 1 ? "1 beginnt" : `${upcoming} beginnen`} später`
        : "Noch keine eingetragen";
  return (
    <Link
      href={monthName ? "/dashboard/raten" : "/dashboard/raten?aus=grundlage"}
      className={cx(
        "flex min-w-0 items-center gap-3 rounded-tile border border-line bg-surface p-4 text-ink shadow-sm",
        "transition duration-(--motion-fast) ease-standard hover:border-accent/60 active:scale-[0.98] motion-reduce:active:scale-100",
        focusRing,
        className,
      )}
    >
      <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-[20px]">
        {emoji ?? STANDARD_INSTALLMENT_EMOJI}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-snug font-bold">{title}</span>
        <span className="block text-[13px] text-muted tabular-nums">{detail}</span>
      </span>
      <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </Link>
  );
}
