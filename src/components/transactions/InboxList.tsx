"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

import { importTemplate } from "@/lib/actions";
import type { InboxItem } from "@/lib/transactions";
import { Button, Card, cx, focusRing } from "@/components/ui";

import { choiceLabel, formatDay, formatMonth, formatSigned, SOURCE_LABEL } from "./labels";
import { useAssign } from "./useAssign";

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
              onMore={() =>
                openSheet({
                  id: item.id,
                  title: item.title,
                  amount: item.amount,
                  currency: item.currency,
                  date: item.date,
                  year: item.year,
                  month: item.month,
                  columns: item.columns,
                  assigned: false,
                })
              }
            />
          </li>
        ))}
      </ul>
      {ui}
    </>
  );
}

function InboxCard({
  item,
  readOnly,
  large,
  busy,
  onAssign,
  onMore,
}: {
  item: InboxItem;
  readOnly: boolean;
  large: boolean;
  busy: boolean;
  onAssign: (choice: NonNullable<InboxItem["suggestion"]>) => void;
  onMore: () => void;
}) {
  const monthMissing = item.columns === null && item.amount < 0;
  const { suggestion, alternative } = item;
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-3">
        <span className={cx("min-w-0 truncate font-bold", large ? "text-[17px]" : "text-body")}>{item.title}</span>
        <span className={cx("shrink-0 font-bold tabular-nums", large ? "text-[17px]" : "text-body", item.amount > 0 && "text-positive")}>
          {formatSigned(item.amount, item.currency)}
        </span>
      </div>
      <p className="mt-0.5 text-caption text-muted">
        Zu prüfen · {SOURCE_LABEL[item.source]} · {formatDay(item.date)}
      </p>

      {!readOnly &&
        (monthMissing ? (
          <MissingMonth item={item} busy={busy} onIgnore={() => onAssign({ kind: "ignore" })} />
        ) : (
          <div className="mt-3 flex gap-2">
            {suggestion && (
              <Button className="min-w-0 flex-1" size="sm" disabled={busy} onClick={() => onAssign(suggestion)}>
                <span className="truncate">{choiceLabel(suggestion, item.columns)}</span>
              </Button>
            )}
            {alternative && (
              <Button variant="secondary" size="sm" className="min-w-0 flex-1" disabled={busy} onClick={() => onAssign(alternative)}>
                <span className="truncate">{choiceLabel(alternative, item.columns)}</span>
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
              await importTemplate(data);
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
