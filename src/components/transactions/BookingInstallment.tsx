"use client";

import { useOptimistic, useState, useTransition } from "react";

import { countMonths, sameMonth, type BookingDetail, type BookingRate, type YearMonth } from "@/lib/booking-detail";
import { unlinkEntryBooking } from "@/lib/entry-link-actions";
import { formatEuro } from "@/lib/format";
import { assignToInstallment } from "@/lib/installment-actions";
import { FAILED } from "@/lib/messages";
import { createPlanFromBooking } from "@/lib/plan-from-booking-actions";
import { similarAmount } from "@/lib/subscriptions";
import { GroupHeading } from "@/components/budget/GroupHeading";
import { InstallmentForm } from "@/components/installments/InstallmentForm";
import { refusedText } from "@/components/installments/labels";
import { IconCheck, IconChevronRight } from "@/components/icons";
import { Button, cx, focusRing } from "@/components/ui";

import { Group, GroupLink, rowClass } from "./BookingRows";

/** "Zu welcher Rate?": the Raten that run in the booking's month, the ones that fit its amount first. */
export function BookingInstallment({
  detail,
  onNew,
  onSaved,
}: {
  detail: BookingDetail;
  onNew: () => void;
  onSaved: (message: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const cents = Math.round(Math.abs(detail.amount) * 100);
  const fits = detail.rates.filter((r) => similarAmount(Math.round(r.amount * 100), cents));
  const others = detail.rates.filter((r) => !fits.includes(r));
  const { rate } = detail;
  const [pickedId, setPickedId] = useOptimistic(rate?.id ?? null);

  function choose(r: BookingRate) {
    if (r.id === rate?.id) return onSaved("Schon zugeordnet");
    setError(null);
    startTransition(async () => {
      setPickedId(r.id);
      try {
        const result = await assignToInstallment(detail.id, r.id);
        if (result.ok) onSaved(`Rate ${r.number} von ${r.count} · ${r.label}`);
        else setError(refusedText(result.reason));
      } catch {
        setError(FAILED);
      }
    });
  }

  const group = (label: string, rates: BookingRate[]) =>
    rates.length > 0 && (
      <div className="mt-4">
        <GroupHeading label={label} count={rates.length} />
        <Group>
          {rates.map((r) => (
            <button
              key={r.id}
              type="button"
              disabled={busy}
              aria-pressed={r.id === pickedId}
              onClick={() => choose(r)}
              className={cx(rowClass, "text-left", focusRing)}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold">{r.label}</span>
                <span className="block text-caption text-muted tabular-nums">
                  {formatEuro(r.amount)} · Rate {r.number} von {r.count}
                </span>
              </span>
              {r.id === pickedId ? (
                <IconCheck className="h-5 w-5 shrink-0 text-accent [stroke-width:2.6]" />
              ) : (
                <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
              )}
            </button>
          ))}
        </Group>
      </div>
    );

  return (
    <>
      {group("Passt zum Betrag", fits)}
      {group("Andere Raten", others)}
      {error && (
        <p role="alert" className="mx-1 mt-3 text-callout font-semibold text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      {rate ? (
        <>
          <Group>
            <GroupLink href={`/dashboard/raten?rate=${rate.id}`} label={`${rate.label} ansehen und ändern`} />
          </Group>
          <Button
            variant="outline"
            block
            className="mt-4"
            disabled={busy}
            onClick={() =>
              startTransition(async () => {
                await unlinkEntryBooking(rate.entryId, detail.id);
                onSaved("Zurück bei „Zu prüfen“");
              })
            }
          >
            Gehört zu keiner Rate
          </Button>
        </>
      ) : (
        <Button block className="mt-5" disabled={busy} onClick={onNew}>
          + Neue Rate aus diesem Umsatz
        </Button>
      )}
    </>
  );
}

/** "Neue Rate" filled from the booking: name, amount, number and category as far as the app knows them. */
export function NewBookingInstallment({
  detail,
  month,
  onSaved,
}: {
  detail: BookingDetail;
  /** The month the booking counts for. */
  month: YearMonth;
  onSaved: (message: string) => void;
}) {
  const { rateHint: hint, place } = detail;
  const columns = (detail.months.find((m) => sameMonth(m, month))?.columns ?? []).filter((c) => c.budgetLimit === null);
  const placed = place?.kind === "column" && columns.some((c) => c.id === place.columnId) ? place.columnId : null;
  return (
    <div className="mt-4">
      <InstallmentForm
        month={month}
        columns={columns}
        draft={{
          label: detail.entryLabel ?? detail.merchant,
          amount: Math.abs(detail.amount),
          count: hint.count,
          number: Math.max(1, countMonths(hint.first, month)),
          columnId: placed,
        }}
        onSave={({ label, cents, count, first, columnId }) =>
          createPlanFromBooking({
            transactionId: detail.id,
            columnId,
            label,
            cents,
            dueDay: Number(detail.date.slice(8, 10)),
            schedule: { kind: "installment", count, first },
          })
        }
        onSaved={({ label, count, first }) => onSaved(`${label}: Rate ${countMonths(first, month)} von ${count}`)}
      />
    </div>
  );
}
