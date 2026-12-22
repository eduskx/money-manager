"use client";

import type { ReactNode } from "react";

import type { ColumnOption, TransactionView } from "@/lib/transactions";
import { Card, cx, focusRing } from "@/components/ui";

import { formatShortDay, formatSigned } from "./labels";
import { useAssign } from "./useAssign";

/**
 * The month's done transactions (prototype C list): initial, name, where
 * it went, amount. A tap opens the sheet to move it or send it back to the
 * inbox. Viewers only read.
 */
export function TransactionList({
  items,
  year,
  month,
  columns,
  readOnly = false,
  footer,
}: {
  items: TransactionView[];
  year: number;
  month: number;
  columns: ColumnOption[] | null;
  readOnly?: boolean;
  /** Last line inside the card, e.g. "Alle 23 Umsätze". */
  footer?: ReactNode;
}) {
  const { openSheet, ui } = useAssign();

  return (
    <>
      <Card padding="none" className="px-2 py-1.5">
        <ul>
          {items.map((t) => {
            const content = (
              <>
                <span
                  aria-hidden
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold"
                >
                  {t.title.slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold">{t.title}</span>
                  <span className="block truncate text-caption text-muted">
                    {formatShortDay(t.date)} · {t.assignedTo ?? "zu prüfen"}
                    {t.transfer ? " · Umbuchung erkannt" : t.byRule && " · automatisch"}
                  </span>
                </span>
                <span
                  className={cx(
                    "shrink-0 text-body font-semibold tabular-nums",
                    t.ignored ? "text-faint line-through" : t.amount > 0 && "text-positive",
                  )}
                >
                  {formatSigned(t.amount, t.currency)}
                </span>
              </>
            );
            return (
              <li key={t.id}>
                {readOnly ? (
                  <div className="flex min-h-14 items-center gap-3 px-2 py-2">{content}</div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      openSheet({
                        id: t.id,
                        title: t.title,
                        amount: t.amount,
                        currency: t.currency,
                        date: t.date,
                        // "Alle Umsätze" also lists what is still to check.
                        assigned: t.assignedTo !== null,
                        split: t.split && { year, month, columns, parts: t.split },
                      })
                    }
                    className={cx(
                      "flex min-h-14 w-full items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken",
                      focusRing,
                    )}
                  >
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {footer}
      </Card>
      {ui}
    </>
  );
}
