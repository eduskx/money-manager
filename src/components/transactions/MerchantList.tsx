"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useMemo, useState, useTransition } from "react";

import { confirmMerchantName, setMerchantName } from "@/lib/merchant-name-actions";
import { groupMerchants } from "@/lib/merchant-groups";
import type { MerchantView } from "@/lib/merchant-names";
import { MAX_MERCHANT_NAME } from "@/lib/transaction-rules";
import { IconChevronRight, IconSearch } from "@/components/icons";
import { Button, Card, cx, focusRing, Sheet, TextField, Toast, useToast } from "@/components/ui";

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
 * "Passt so" (L4, Edu's pick B).
 */
export function MerchantList({ merchants, readOnly }: { merchants: MerchantView[]; readOnly: boolean }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<MerchantView | null>(null);
  const toast = useToast();
  const visible = useMemo(() => merchants.filter((m) => matches(m, query)), [merchants, query]);
  const { open: unchecked, checked } = useMemo(() => groupMerchants(visible), [visible]);
  const row = (m: MerchantView) => (
    <li key={m.key}>
      <MerchantRow merchant={m} onOpen={readOnly ? null : () => setOpen(m)} />
    </li>
  );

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
          <MerchantSection title="Noch nicht geprüft" count={unchecked.length}>
            {unchecked.map(row)}
          </MerchantSection>
          <MerchantSection title="Geprüft" count={checked.length} className="mt-8">
            {checked.map(row)}
          </MerchantSection>
        </>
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

function MerchantSection({
  title,
  count,
  className = "mt-4",
  children,
}: {
  title: string;
  count: number;
  className?: string;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className={className}>
      <h2 className="mx-1 mb-2 flex items-baseline justify-between text-callout font-semibold text-muted">
        <span>{title}</span>
        <span className="text-caption tabular-nums">{count}</span>
      </h2>
      <Card padding="none" className="px-2 py-1.5">
        <ul>{children}</ul>
      </Card>
    </section>
  );
}

function MerchantRow({ merchant: m, onOpen }: { merchant: MerchantView; onOpen: (() => void) | null }) {
  const content = (
    <>
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold">
        {m.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold">{m.name}</span>
        <span className="block truncate text-caption text-muted">
          {countLabel(m.count)}
          {m.own && ` · Bank: ${m.bankName}`}
        </span>
      </span>
    </>
  );
  if (!onOpen) return <div className="flex min-h-14 items-center gap-3 px-2 py-2">{content}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${m.name}${m.own ? ` (bei der Bank ${m.bankName})` : ""}, ${countLabel(m.count)}, umbenennen`}
      className={cx(
        "flex min-h-14 w-full items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken",
        "transition-colors duration-(--motion-fast) ease-standard",
        focusRing,
      )}
    >
      {content}
      <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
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
