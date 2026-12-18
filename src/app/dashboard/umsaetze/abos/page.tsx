import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { subscriptionTotals, type Subscription } from "@/lib/subscriptions";
import { loadSubscriptions } from "@/lib/transaction-search";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { formatCents } from "@/components/transactions/labels";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Abos & Verträge" };

const nextFormat = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" });
const monthYearFormat = new Intl.DateTimeFormat("de-DE", { month: "short", year: "numeric", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "short", timeZone: "UTC" });

function date(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function caption(s: Subscription): string {
  const next = s.cadence === "monthly" ? nextFormat.format(date(s.next)) : monthYearFormat.format(date(s.next));
  return `nächste ca. ${next}`;
}

function SubscriptionRows({ title, subs }: { title: string; subs: Subscription[] }) {
  if (subs.length === 0) return null;
  return (
    <section aria-label={title} className="mt-5">
      <h2 className="mx-1.5 mb-2 text-caption font-bold tracking-[0.12em] text-muted uppercase">{title}</h2>
      <Card padding="none" className="px-2 py-1.5">
        <ul>
          {subs.map((s) => (
            <li key={s.key} className="flex min-h-14 items-center gap-3 px-2 py-2">
              <span
                aria-hidden
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold"
              >
                {s.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                  <span className="truncate text-body font-semibold">{s.name}</span>
                  {s.change && (
                    <span className="rounded-full bg-warning/15 px-2 py-0.5 text-micro font-bold text-warning tabular-nums">
                      {s.change.deltaCents > 0 ? "+" : "−"}
                      {formatCents(Math.abs(s.change.deltaCents))} seit {monthFormat.format(date(s.change.since))}
                    </span>
                  )}
                </span>
                <span className="block truncate text-caption text-muted">{caption(s)}</span>
              </span>
              <span className="shrink-0 text-body font-semibold tabular-nums">{formatCents(s.cents)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

// Recurring payments found in the household's transactions (nothing is
// stored; see src/lib/subscriptions.ts).
export default async function AbosPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const subs = await loadSubscriptions(household.id);
  const totals = subscriptionTotals(subs);

  return (
    <div className="mx-auto max-w-[640px]">
      <SubPageHeader backHref="/dashboard/umsaetze" backLabel="Umsätze" title="Abos & Verträge" />
      {subs.length === 0 ? (
        <Card padding="lg" className="mt-4 text-callout text-muted">
          Noch nichts gefunden. Ein Abo erkennt die App, sobald derselbe Händler drei Monate in Folge einen ähnlichen
          Betrag abbucht (oder zweimal im Abstand von einem Jahr).
        </Card>
      ) : (
        <>
          <Card padding="lg" className="mt-4">
            <p className="text-caption font-semibold text-muted">Laufende Kosten</p>
            <p className="mt-0.5 text-display font-bold tabular-nums">
              {formatCents(totals.monthly)} <span className="text-body font-medium text-muted">im Monat</span>
            </p>
            <p className="mt-0.5 text-callout text-muted tabular-nums">
              {formatCents(totals.yearly)} im Jahr · {subs.length} gefunden
            </p>
          </Card>
          <SubscriptionRows title="Monatlich" subs={subs.filter((s) => s.cadence === "monthly")} />
          <SubscriptionRows title="Jährlich" subs={subs.filter((s) => s.cadence === "yearly")} />
          <p className="mx-1.5 mt-4 text-caption text-muted">
            Gefunden in deinen Umsätzen: gleicher Händler, ähnlicher Betrag, regelmäßig. „ca.“, weil Banken an
            Wochenenden später buchen.
          </p>
        </>
      )}
    </div>
  );
}
