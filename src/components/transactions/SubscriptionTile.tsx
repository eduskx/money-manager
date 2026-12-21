import Link from "next/link";

import type { Subscription } from "@/lib/subscriptions";
import { IconChevronRight } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

import { formatCents } from "./labels";

/** Initials shown on the tile before "+N". */
const SHOWN = 3;

/**
 * "Abos & Verträge" on the Umsätze tab: the monthly cost of everything
 * recurring, with the first merchants as initials. Leads to the list.
 */
export function SubscriptionTile({ subs, monthlyCents }: { subs: Subscription[]; monthlyCents: number }) {
  const rest = subs.length - SHOWN;
  return (
    <Link
      href="/dashboard/umsaetze/abos"
      className={cx(
        "mt-4 flex min-h-20 items-center gap-3 rounded-card bg-surface px-4 py-3.5 hover:bg-sunken/60",
        focusRing,
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-caption font-semibold text-muted">Abos &amp; Verträge</span>
        {subs.length === 0 ? (
          <span className="block text-callout text-muted">Noch keine erkannt · selbst eintragen</span>
        ) : (
          <span className="block text-headline font-bold tabular-nums">
            {formatCents(monthlyCents)} <span className="text-callout font-medium text-muted">im Monat</span>
          </span>
        )}
      </span>
      <span aria-hidden className="flex shrink-0 pl-2">
        {subs.slice(0, SHOWN).map((s) => (
          <span
            key={s.key}
            className="-ml-2 grid h-8 w-8 place-items-center rounded-full border-2 border-surface bg-sunken text-caption font-bold"
          >
            {s.name.slice(0, 1).toUpperCase()}
          </span>
        ))}
        {rest > 0 && (
          <span className="-ml-2 grid h-8 w-8 place-items-center rounded-full border-2 border-surface bg-sunken text-micro font-bold">
            +{rest}
          </span>
        )}
      </span>
      <span className="sr-only">, {subs.length} gefunden</span>
      <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
    </Link>
  );
}
