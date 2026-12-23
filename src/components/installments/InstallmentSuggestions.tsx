"use client";

import { useCallback, useEffect, useState } from "react";

import { formatEuro } from "@/lib/format";
import { loadPlanSuggestionList } from "@/lib/plan-from-booking-actions";
import type { PlanSuggestion } from "@/lib/plan-suggestions";
import { GroupHeading } from "@/components/budget/GroupHeading";
import { useAssign } from "@/components/transactions/useAssign";
import { Button, Card } from "@/components/ui";

import { PickBooking } from "./PickBooking";

/** More monthly charges than this would bury the Raten. */
const MAX_MONTHLY_HINTS = 5;

/**
 * Bookings that could be a Rate: what looks like one, steady monthly
 * charges, and the way to pick any other. Each opens the booking's sheet at
 * "Neue Rate", filled in.
 */
export function InstallmentSuggestions({ monthId, monthName }: { monthId: string; monthName: string }) {
  const [list, setList] = useState<PlanSuggestion[]>([]);
  const [picking, setPicking] = useState(false);
  const load = useCallback(() => {
    // An extra: without suggestions the page still works.
    loadPlanSuggestionList().then(setList, () => setList([]));
  }, []);
  useEffect(load, [load]);
  const { openSheet, ui } = useAssign(load);

  const likely = list.filter((s) => s.kind === "installment");
  const monthly = list.filter((s) => s.kind === "fixed" && s.repeatMonths === 1).slice(0, MAX_MONTHLY_HINTS);

  const group = (label: string, items: PlanSuggestion[]) =>
    items.length > 0 && (
      <section className="mt-6">
        <GroupHeading label={label} count={items.length} />
        <Card padding="none">
          <ul className="divide-y divide-line">
            {items.map((s) => (
              <li key={s.transactionId} className="flex min-h-16 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-bold">{s.name}</span>
                  <span className="block text-caption text-muted tabular-nums">
                    {formatEuro(s.cents / 100)} ·{" "}
                    {s.installment
                      ? `Rate ${s.installment.number} von ${s.installment.count}`
                      : s.bookings === 1
                        ? "1 Zahlung"
                        : `${s.bookings} Zahlungen`}
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${s.name} als Rate eintragen`}
                  onClick={() =>
                    openSheet({
                      id: s.transactionId,
                      title: s.name,
                      amount: -s.cents / 100,
                      currency: "EUR",
                      assigned: s.columnId !== null,
                      asRate: true,
                    })
                  }
                >
                  Als Rate
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      </section>
    );

  return (
    <>
      {group("Sieht nach einer Rate aus", likely)}
      {group("Kommt jeden Monat", monthly)}
      <Button variant="outline" block className="mt-6" onClick={() => setPicking(true)}>
        Rate aus einem Umsatz anlegen
      </Button>
      {picking && (
        <PickBooking
          monthId={monthId}
          monthName={monthName}
          onClose={() => setPicking(false)}
          onPick={(row) => {
            setPicking(false);
            openSheet({
              id: row.id,
              title: row.merchant,
              amount: row.amount,
              currency: "EUR",
              date: row.date,
              assigned: row.group === "assigned",
              asRate: true,
            });
          }}
        />
      )}
      {ui}
    </>
  );
}
