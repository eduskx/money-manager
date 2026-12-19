"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { type ReactNode, useEffect, useMemo, useState, useTransition } from "react";

import { confirmMerchantName, confirmMerchantNames, setMerchantName } from "@/lib/merchant-name-actions";
import { groupMerchants } from "@/lib/merchant-groups";
import type { MerchantView } from "@/lib/merchant-names";
import { MAX_MERCHANT_NAME } from "@/lib/transaction-rules";
import { IconCheck, IconChevronRight, IconSearch } from "@/components/icons";
import { Button, Card, cx, focusRing, Sheet, TextField, Toast, useLongPress, useToast } from "@/components/ui";

/** Show the search field from this many merchants on. */
const SEARCH_FROM = 8;

const MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
] as const;

function countLabel(count: number): string {
  return count === 1 ? "1 Umsatz" : `${count} Umsätze`;
}

/** "3 im Dezember · 12 insgesamt"; just "12 Umsätze" outside the month. */
function bookingsLabel(m: MerchantView, monthName: string): string {
  if (m.monthCount === 0) return countLabel(m.count);
  if (m.monthCount === m.count) return `${countLabel(m.count)} im ${monthName}`;
  return `${m.monthCount} im ${monthName} · ${m.count} insgesamt`;
}

function matches(m: MerchantView, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("de-DE");
  if (!q) return true;
  return m.name.toLocaleLowerCase("de-DE").includes(q) || m.bankName.toLocaleLowerCase("de-DE").includes(q);
}

/** The merchant page (S5, Edu's pick A): every booking, rename, category. */
export function merchantHref(key: string): string {
  return `/dashboard/umsaetze/haendler/${encodeURIComponent(key)}`;
}

/**
 * Every merchant of the household: those with bookings in the selected month
 * first, then the others, each by number of bookings (`groupMerchants`).
 * Checked merchants carry a tick on the avatar. A tap opens the merchant's
 * page with its bookings, renaming, "Passt so" and "immer in Kategorie" (S5,
 * Edu's pick A). Holding an unchecked merchant (or "Auswählen") starts a
 * selection: tick several, then "Passt so" for all.
 */
export function MerchantList({
  merchants,
  month,
  readOnly,
}: {
  merchants: MerchantView[];
  month: { year: number; month: number };
  readOnly: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  // null = not selecting; else the keys ticked so far.
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [busy, startBusy] = useTransition();
  const toast = useToast();
  const visible = useMemo(() => merchants.filter((m) => matches(m, query)), [merchants, query]);
  const { inMonth, other } = useMemo(() => groupMerchants(visible), [visible]);
  const unchecked = useMemo(() => visible.filter((m) => !m.checked), [visible]);
  const monthName = MONTHS[month.month - 1];
  const selecting = selected !== null;

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const allTicked = selecting && unchecked.length > 0 && unchecked.every((m) => selected.has(m.key));
  // Only unchecked merchants can be selected: none left, no switch.
  const selectAction =
    readOnly || unchecked.length === 0 ? null : selecting ? (
      <HeaderAction
        label={allTicked ? "Keine" : "Alle"}
        onClick={() => setSelected(allTicked ? new Set() : new Set(unchecked.map((m) => m.key)))}
      />
    ) : (
      <HeaderAction label="Auswählen" onClick={() => setSelected(new Set())} />
    );

  function confirmSelected() {
    if (!selected || selected.size === 0) return;
    const keys = Array.from(selected);
    startBusy(async () => {
      const count = await confirmMerchantNames(keys);
      if (count === 0) {
        toast.show({ text: "Das ließ sich nicht speichern." });
        return;
      }
      setSelected(null);
      toast.show({ text: count === 1 ? "1 Händler ist geprüft" : `${count} Händler sind geprüft` });
      router.refresh();
    });
  }

  return (
    <>
      {merchants.length >= SEARCH_FROM && (
        <label className="relative mt-4 block">
          <span className="sr-only">Händler suchen</span>
          <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Händler suchen"
            className={cx(
              "block min-h-12 w-full rounded-field border border-line bg-surface pr-3.5 pl-11 text-base text-ink",
              "placeholder:text-faint outline-none focus:border-accent focus:ring-2 focus:ring-accent/25",
            )}
          />
        </label>
      )}

      {visible.length === 0 ? (
        <Card className="mt-4 text-callout text-muted">Kein Händler passt zu „{query.trim()}“.</Card>
      ) : (
        <>
          {[
            { title: `Im ${monthName} ${month.year}`, items: inMonth },
            { title: "Andere Monate", items: other },
          ]
            .filter((g) => g.items.length > 0)
            .map((g, i) => (
              <MerchantSection
                key={g.title}
                title={g.title}
                count={g.items.length}
                className={i === 0 ? "mt-4" : "mt-8"}
                // Selecting is for the whole list: its switch sits on the first header.
                action={i === 0 ? selectAction : null}
              >
                {g.items.map((m) => (
                  <li key={m.key} className={cx(selecting && m.checked && "opacity-50")}>
                    {selecting && !m.checked ? (
                      <SelectRow
                        merchant={m}
                        monthName={monthName}
                        ticked={selected.has(m.key)}
                        onToggle={() => toggle(m.key)}
                      />
                    ) : (
                      <MerchantRow
                        merchant={m}
                        monthName={monthName}
                        disabled={selecting}
                        onHold={readOnly || m.checked ? null : () => setSelected(new Set([m.key]))}
                      />
                    )}
                  </li>
                ))}
              </MerchantSection>
            ))}
        </>
      )}

      {selecting && (
        <SelectionBar
          count={selected.size}
          busy={busy}
          onCancel={() => setSelected(null)}
          onConfirm={confirmSelected}
        />
      )}

      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}

function HeaderAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx("-my-2 min-h-11 rounded-full px-3 text-callout font-semibold text-accent hover:bg-sunken", focusRing)}
    >
      {label}
    </button>
  );
}

/**
 * Replaces the tab bar while selecting (same place, same shape), so the
 * action sits in thumb reach. Portaled to <body>: the page content is its
 * own stacking context (pattern canvas), so a z-index there can't cover the
 * tab bar.
 */
function SelectionBar({
  count,
  busy,
  onCancel,
  onConfirm,
}: {
  count: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 z-50 pb-[calc(env(safe-area-inset-bottom)+1rem)] font-ui animate-fade-in">
      <div className="mx-auto max-w-[430px] px-4">
        <div
          role="toolbar"
          aria-label="Auswahl"
          className="flex h-16 items-center gap-2 rounded-full border border-line bg-surface px-2 shadow-float"
        >
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Abbrechen
          </Button>
          <span aria-live="polite" className="min-w-0 flex-1 truncate text-center text-callout text-muted tabular-nums">
            {count === 0 ? "Händler antippen" : `${count} ausgewählt`}
          </span>
          <Button size="sm" disabled={busy || count === 0} onClick={onConfirm}>
            Passt so
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function MerchantSection({
  title,
  count,
  action = null,
  className = "mt-4",
  children,
}: {
  title: string;
  count: number;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className={className}>
      <div className="mx-1 mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-callout font-semibold text-muted">
          <span>{title}</span>
          <span className="text-caption tabular-nums">{count}</span>
        </h2>
        {action}
      </div>
      <Card padding="none" className="px-2 py-1.5">
        <ul>{children}</ul>
      </Card>
    </section>
  );
}

/** Checked merchants (own name or "Passt so") carry a tick on the avatar. */
function MerchantAvatar({ merchant: m }: { merchant: MerchantView }) {
  return (
    <span aria-hidden className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold">
      {m.name.slice(0, 1).toUpperCase()}
      {m.checked && (
        <span className="absolute -right-0.5 -bottom-0.5 grid h-4.5 w-4.5 place-items-center rounded-full bg-accent text-on-accent ring-2 ring-surface">
          <IconCheck className="h-3 w-3" />
        </span>
      )}
    </span>
  );
}

function MerchantText({ merchant: m, monthName }: { merchant: MerchantView; monthName: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-body font-semibold">{m.name}</span>
      <span className="block truncate text-caption text-muted">
        {bookingsLabel(m, monthName)}
        {m.own && ` · Bank: ${m.bankName}`}
      </span>
    </span>
  );
}

function rowLabel(m: MerchantView, monthName: string): string {
  const bank = m.own ? ` (bei der Bank ${m.bankName})` : "";
  return `${m.name}${bank}, ${bookingsLabel(m, monthName)}${m.checked ? ", geprüft" : ""}`;
}

const rowButton = cx(
  "flex min-h-14 w-full items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken",
  "transition-colors duration-(--motion-fast) ease-standard",
  // A long press must not select text or open the iOS link callout.
  "select-none [-webkit-touch-callout:none]",
  focusRing,
);

function MerchantRow({
  merchant: m,
  monthName,
  disabled = false,
  onHold,
}: {
  merchant: MerchantView;
  monthName: string;
  /** While selecting, checked merchants can't be opened. */
  disabled?: boolean;
  onHold: (() => void) | null;
}) {
  const press = useLongPress(() => onHold?.(), onHold !== null);
  const content = (
    <>
      <MerchantAvatar merchant={m} />
      <MerchantText merchant={m} monthName={monthName} />
    </>
  );
  if (disabled) return <div className="flex min-h-14 items-center gap-3 px-2 py-2">{content}</div>;
  return (
    <Link
      href={merchantHref(m.key)}
      draggable={false}
      {...press.handlers}
      onClick={(e) => {
        // A long press started the selection: don't open the page too.
        if (press.consumeClick()) e.preventDefault();
      }}
      aria-label={rowLabel(m, monthName)}
      className={rowButton}
    >
      {content}
      <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
    </Link>
  );
}

/** A row while selecting: the tick circle sits left, a tap toggles it. */
function SelectRow({
  merchant: m,
  monthName,
  ticked,
  onToggle,
}: {
  merchant: MerchantView;
  monthName: string;
  ticked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={ticked}
      onClick={onToggle}
      aria-label={rowLabel(m, monthName)}
      className={rowButton}
    >
      <span
        aria-hidden
        className={cx(
          "grid h-6 w-6 shrink-0 place-items-center rounded-full",
          "transition-colors duration-(--motion-fast) ease-standard",
          ticked ? "bg-accent text-on-accent" : "border-2 border-faint",
        )}
      >
        {ticked && <IconCheck className="h-4 w-4" />}
      </span>
      <MerchantAvatar merchant={m} />
      <MerchantText merchant={m} monthName={monthName} />
    </button>
  );
}

export function RenameSheet({
  merchant,
  onClose,
  onDone,
}: {
  merchant: Pick<MerchantView, "key" | "name" | "bankName" | "own" | "checked"> | null;
  onClose: () => void;
  onDone: (toast: string) => void;
}) {
  const router = useRouter();
  // Starts empty: the current name is only the placeholder, so typing a new
  // one needs no deleting first.
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();

  function keep() {
    if (!merchant) return;
    setError(null);
    startBusy(async () => {
      if (!(await confirmMerchantName(merchant.key))) {
        setError("Das ließ sich nicht speichern.");
        return;
      }
      onDone(`„${merchant.bankName}“ ist geprüft`);
      router.refresh();
    });
  }

  function save(value: string) {
    if (!merchant) return;
    setError(null);
    startBusy(async () => {
      const result = await setMerchantName(merchant.key, value);
      if (!result.ok) {
        setError("Der Name ließ sich nicht speichern.");
        return;
      }
      onDone(result.own ? `Heißt jetzt überall „${result.name}“` : "Wieder der Name der Bank");
      router.refresh();
    });
  }

  return (
    <Sheet open={merchant !== null} onClose={onClose} title="Händler umbenennen">
      {merchant && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(name);
          }}
        >
          <p className="mx-1 -mt-1 text-caption text-muted break-words">Bei der Bank: {merchant.bankName}</p>
          <TextField
            label="Name in der App"
            className="mt-4"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={merchant.name}
            maxLength={MAX_MERCHANT_NAME}
            autoComplete="off"
            enterKeyHint="done"
            error={error ?? undefined}
            hint="Gilt für alle Umsätze dieses Händlers, auch künftige."
          />
          <div className="mt-5 flex gap-3">
            <Button type="submit" block disabled={busy || name.trim().length === 0}>
              Speichern
            </Button>
            {!merchant.checked && (
              <Button type="button" variant="secondary" block disabled={busy} onClick={keep}>
                Passt so
              </Button>
            )}
          </div>
          {!merchant.checked && (
            <p className="mx-1 mt-2 text-caption text-muted">
              „Passt so“ behält den Namen der Bank und hakt den Händler als geprüft ab.
            </p>
          )}
          {merchant.own && (
            <Button variant="ghost" block className="mt-2" disabled={busy} onClick={() => save("")}>
              Namen der Bank verwenden
            </Button>
          )}
        </form>
      )}
    </Sheet>
  );
}
