"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { createMonthPlan } from "@/lib/actions";
import type { InboxItem } from "@/lib/transactions";
import { IconChevronRight } from "@/components/icons";
import { Button, Card, cx, focusRing } from "@/components/ui";

import { choiceLabel, formatDay, formatMonth, formatSigned, SOURCE_LABEL } from "./labels";
import { useAssign } from "./useAssign";
import { useSectionLabels } from "@/components/SectionLabelsProvider";

/**
 * The inbox ("zu prüfen", prototype C): one card per transaction with the
 * two most likely targets as buttons. A tap assigns, the card disappears,
 * a toast offers "Rückgängig". "Mehr" opens every option.
 *
 * `limit` shows only the first cards (start page), `readOnly` hides the
 * buttons for viewers.
 */
export function InboxList({
  items,
  limit,
  readOnly = false,
  large = false,
}: {
  items: InboxItem[];
  limit?: number;
  readOnly?: boolean;
  large?: boolean;
}) {
  const { assign, hidden, openSheet, busy, ui } = useAssign();
  const visible = items.filter((i) => !hidden.has(i.id)).slice(0, limit);

  return (
    <>
      <ul className="flex flex-col gap-2.5">
        {visible.map((item) => (
          <li key={item.id}>
            <InboxCard
              item={item}
              readOnly={readOnly}
              large={large}
              busy={busy}
              onAssign={(choice) => assign(item.id, choice, item.columns)}
              onMore={() => openSheet(sheetTarget(item))}
            />
          </li>
        ))}
      </ul>
      {ui}
    </>
  );
}

function sheetTarget(item: InboxItem) {
  return {
    id: item.id,
    title: item.title,
    amount: item.amount,
    currency: item.currency,
    date: item.date,
    assigned: false,
  };
}

/**
 * The inbox of the Umsätze tab (layout A): one card at a time on a visible
 * stack. Assigning one brings the next; the counter shows the progress
 * ("2 / 4") since the page was opened.
 */
export function InboxStack({
  items,
  total,
  readOnly = false,
}: {
  items: InboxItem[];
  /** All inbox rows, also those beyond the loaded `items`. */
  total: number;
  readOnly?: boolean;
}) {
  const { assign, hidden, openSheet, busy, ui } = useAssign();
  const visible = items.filter((i) => !hidden.has(i.id));
  const remaining = Math.max(total - (items.length - visible.length), visible.length);
  // The highest count seen so far is the "of" in "2 / 4". New rows from a
  // bank sync raise it; assigning lowers only `remaining`.
  const [peak, setPeak] = useState(remaining);
  if (remaining > peak) setPeak(remaining);

  const item = visible[0];
  if (!item) return ui;
  const label = remaining === 1 ? "1 zu prüfen" : `${remaining} zu prüfen`;
  return (
    <section aria-label="Zu prüfen" className="relative mt-4 pb-3">
      {remaining > 2 && (
        <div aria-hidden className="absolute inset-x-6 top-6 bottom-0 rounded-card bg-surface opacity-40" />
      )}
      {remaining > 1 && (
        <div aria-hidden className="absolute inset-x-3 top-3 bottom-1.5 rounded-card bg-surface opacity-70" />
      )}
      <div key={item.id} className="relative animate-fade-in">
        <InboxCard
          item={item}
          readOnly={readOnly}
          large={false}
          busy={busy}
          counter={{ label, position: `${peak - remaining + 1} / ${peak}`, href: "/dashboard/umsaetze/pruefen" }}
          onAssign={(choice) => assign(item.id, choice, item.columns)}
          onMore={() => openSheet(sheetTarget(item))}
        />
      </div>
      {ui}
    </section>
  );
}

function InboxCard({
  item,
  readOnly,
  large,
  busy,
  counter,
  onAssign,
  onMore,
}: {
  item: InboxItem;
  readOnly: boolean;
  large: boolean;
  busy: boolean;
  /** Stack mode: "4 zu prüfen" and the position, above the title. */
  counter?: { label: string; position: string; href?: string };
  onAssign: (choice: NonNullable<InboxItem["suggestion"]>) => void;
  onMore: () => void;
}) {
  const sections = useSectionLabels();
  const monthMissing = item.columns === null && item.amount < 0;
  const { suggestion, alternative } = item;
  return (
    <Card>
      {(() => {
        const head = (
          <>
            {counter && (
              <div className="mb-1 flex items-baseline justify-between gap-3 text-caption font-semibold">
                <h2 className="text-accent">{counter.label}</h2>
                <span className="flex items-center gap-0.5 text-muted tabular-nums">
                  <span className="sr-only">Umsatz </span>
                  {counter.position}
                  {counter.href && <IconChevronRight className="h-4 w-4" />}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3">
              <span className={cx("min-w-0 truncate font-bold", large ? "text-[17px]" : "text-body")}>{item.title}</span>
              <span className={cx("shrink-0 font-bold tabular-nums", large ? "text-[17px]" : "text-body", item.amount > 0 && "text-positive")}>
                {formatSigned(item.amount, item.currency)}
              </span>
            </div>
            <p className="mt-0.5 text-caption text-muted">
              {!counter && "Zu prüfen · "}
              {SOURCE_LABEL[item.source]} · {formatDay(item.date)}
            </p>
          </>
        );
        // The head (not the buttons) leads to the full inbox list.
        return counter?.href ? (
          <Link
            href={counter.href}
            aria-label={`${counter.label}, alle anzeigen`}
            className={cx("-m-2 block rounded-tile p-2 hover:bg-sunken", focusRing)}
          >
            {head}
          </Link>
        ) : (
          head
        );
      })()}

      {!readOnly &&
        (monthMissing ? (
          <MissingMonth item={item} busy={busy} onIgnore={() => onAssign({ kind: "ignore" })} />
        ) : (
          <div className="mt-3 flex gap-2">
            {suggestion && (
              <Button className="min-w-0 flex-1" size="sm" disabled={busy} onClick={() => onAssign(suggestion)}>
                <span className="truncate">{choiceLabel(suggestion, item.columns, sections)}</span>
              </Button>
            )}
            {alternative && (
              <Button variant="secondary" size="sm" className="min-w-0 flex-1" disabled={busy} onClick={() => onAssign(alternative)}>
                <span className="truncate">{choiceLabel(alternative, item.columns, sections)}</span>
              </Button>
            )}
            <button
              type="button"
              onClick={onMore}
              aria-label={`Weitere Optionen für ${item.title}`}
              className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-ink hover:bg-line", focusRing)}
            >
              <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="19" cy="12" r="2" />
              </svg>
            </button>
          </div>
        ))}
    </Card>
  );
}

/** The booking month was never created: offer to create it, or to ignore. */
function MissingMonth({ item, busy, onIgnore }: { item: InboxItem; busy: boolean; onIgnore: () => void }) {
  const router = useRouter();
  const [creating, startCreating] = useTransition();
  return (
    <div className="mt-3">
      <p className="text-callout text-muted">{formatMonth(item.year, item.month)} ist noch nicht angelegt.</p>
      <div className="mt-2 flex gap-2">
        <Button
          size="sm"
          className="flex-1"
          disabled={busy || creating}
          onClick={() =>
            startCreating(async () => {
              const data = new FormData();
              data.set("year", String(item.year));
              data.set("month", String(item.month));
              await createMonthPlan(data);
              router.refresh();
            })
          }
        >
          {creating ? "Wird angelegt …" : "Monat anlegen"}
        </Button>
        <Button variant="secondary" size="sm" className="flex-1" disabled={busy || creating} onClick={onIgnore}>
          Ignorieren
        </Button>
      </div>
    </div>
  );
}
