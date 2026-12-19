"use client";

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

function countLabel(count: number): string {
  return count === 1 ? "1 Umsatz" : `${count} Umsätze`;
}

function matches(m: MerchantView, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("de-DE");
  if (!q) return true;
  return m.name.toLocaleLowerCase("de-DE").includes(q) || m.bankName.toLocaleLowerCase("de-DE").includes(q);
}

/**
 * Every merchant of the household: not checked yet first, then the checked
 * ones (`groupMerchants`). A tap opens a sheet to give it an own name (shown
 * everywhere, also for future bookings) or to keep the bank's name with
 * "Passt so" (L4, Edu's pick B). Holding an unchecked merchant (or
 * "Auswählen") starts a selection: tick several, then "Passt so" for all.
 */
export function MerchantList({ merchants, readOnly }: { merchants: MerchantView[]; readOnly: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<MerchantView | null>(null);
  // null = not selecting; else the keys ticked so far.
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [busy, startBusy] = useTransition();
  const toast = useToast();
  const visible = useMemo(() => merchants.filter((m) => matches(m, query)), [merchants, query]);
  const { open: unchecked, checked } = useMemo(() => groupMerchants(visible), [visible]);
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
          <MerchantSection
            title="Noch nicht geprüft"
            count={unchecked.length}
            action={
              readOnly ? null : selecting ? (
                <HeaderAction
                  label={allTicked ? "Keine" : "Alle"}
                  onClick={() => setSelected(allTicked ? new Set() : new Set(unchecked.map((m) => m.key)))}
                />
              ) : (
                <HeaderAction label="Auswählen" onClick={() => setSelected(new Set())} />
              )
            }
          >
            {unchecked.map((m) => (
              <li key={m.key}>
                {selecting ? (
                  <SelectRow merchant={m} ticked={selected.has(m.key)} onToggle={() => toggle(m.key)} />
                ) : (
                  <MerchantRow
                    merchant={m}
                    onOpen={readOnly ? null : () => setOpen(m)}
                    onHold={readOnly ? null : () => setSelected(new Set([m.key]))}
                  />
                )}
              </li>
            ))}
          </MerchantSection>
          <MerchantSection title="Geprüft" count={checked.length} className="mt-8">
            {checked.map((m) => (
              <li key={m.key} className={cx(selecting && "opacity-50")}>
                <MerchantRow merchant={m} onOpen={readOnly || selecting ? null : () => setOpen(m)} onHold={null} />
              </li>
            ))}
          </MerchantSection>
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

      <RenameSheet
        // Fresh field per merchant.
        key={open?.key ?? "none"}
        merchant={open}
        onClose={() => setOpen(null)}
        onDone={(text) => {
          setOpen(null);
          toast.show({ text });
        }}
      />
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

function MerchantAvatar({ merchant: m }: { merchant: MerchantView }) {
  return (
    <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold">
      {m.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function MerchantText({ merchant: m }: { merchant: MerchantView }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-body font-semibold">{m.name}</span>
      <span className="block truncate text-caption text-muted">
        {countLabel(m.count)}
        {m.own && ` · Bank: ${m.bankName}`}
      </span>
    </span>
  );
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
  onOpen,
  onHold,
}: {
  merchant: MerchantView;
  onOpen: (() => void) | null;
  onHold: (() => void) | null;
}) {
  const press = useLongPress(() => onHold?.(), onHold !== null);
  const content = (
    <>
      <MerchantAvatar merchant={m} />
      <MerchantText merchant={m} />
    </>
  );
  if (!onOpen) return <div className="flex min-h-14 items-center gap-3 px-2 py-2">{content}</div>;
  return (
    <button
      type="button"
      {...press.handlers}
      onClick={() => {
        if (!press.consumeClick()) onOpen();
      }}
      aria-label={`${m.name}${m.own ? ` (bei der Bank ${m.bankName})` : ""}, ${countLabel(m.count)}, umbenennen`}
      className={rowButton}
    >
      {content}
      <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
    </button>
  );
}

/** A row while selecting: the tick circle sits left, a tap toggles it. */
function SelectRow({ merchant: m, ticked, onToggle }: { merchant: MerchantView; ticked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={ticked}
      onClick={onToggle}
      aria-label={`${m.name}, ${countLabel(m.count)}`}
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
      <MerchantText merchant={m} />
    </button>
  );
}

export function RenameSheet({
  merchant,
  onClose,
  onDone,
}: {
  merchant: MerchantView | null;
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
              „Passt so“ behält den Namen der Bank und schiebt den Händler zu „Geprüft“.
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
