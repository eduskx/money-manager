"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { startBankConnection, type ConnectState } from "@/lib/bank/actions";
import { requestBankSync } from "@/lib/bank/request-sync";
import { CALLBACK_MESSAGE, type AccountView, type ConnectionView } from "@/lib/bank/view";
import { IconRefresh } from "@/components/icons";
import { Button, Card, cx, focusRing, Toast, useToast } from "@/components/ui";

import { AccountRoleSheet } from "./AccountRoleSheet";
import { BankTile } from "./BankTile";
import { ConnectSheet } from "./ConnectSheet";

const NO_ANSWER = "Die Bank antwortet gerade nicht. Versuch es später noch einmal.";

/**
 * Bank part of the Umsätze tab (approved mockup): one card per connection
 * with its status and "↻", or the prompt to connect a bank. Automatic
 * fetching lives in BankAutoRefresh (dashboard layout); the button is
 * limited to once a minute by the server.
 */
export function BankSync({
  connections,
  hasCredential,
  hasPasskey,
  savingsAccounts = [],
}: {
  connections: ConnectionView[];
  hasCredential: boolean;
  hasPasskey: boolean;
  /** Savings accounts a bank account can feed (role sheet). */
  savingsAccounts?: { id: string; name: string }[];
}) {
  const toast = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<AccountView | null>(null);

  function sync(auto: boolean) {
    startTransition(async () => {
      let summary: Awaited<ReturnType<typeof requestBankSync>>;
      try {
        summary = await requestBankSync(auto);
      } catch {
        toast.show({ text: NO_ANSWER });
        return;
      }
      if (!summary) return;
      // Inside a transition again: "Wird abgerufen …" stays until the new rows are here.
      if (summary.connections > 0) startTransition(() => router.refresh());
      if (summary.added > 0) {
        const added = summary.added === 1 ? "1 neuer Umsatz" : `${summary.added} neue Umsätze`;
        const paired =
          summary.reconciled === 0
            ? ""
            : summary.reconciled === 1
              ? ", 1 mit PayPal abgeglichen"
              : `, ${summary.reconciled} mit PayPal abgeglichen`;
        toast.show({ text: added + paired });
      } else if (summary.renew > 0 && !auto) {
        toast.show({ text: "Die Freigabe ist abgelaufen. Bitte verlängern." });
      } else if (summary.failed > 0 && !auto) {
        toast.show({ text: NO_ANSWER });
      } else if (!auto && summary.connections > 0) {
        toast.show({ text: "Nichts Neues" });
      } else if (!auto) {
        toast.show({ text: "Gerade erst abgerufen" });
      }
    });
  }

  return (
    <>
      <CallbackToast show={toast.show} />
      {connections.length === 0 ? (
        <ConnectPrompt hasCredential={hasCredential} hasPasskey={hasPasskey} />
      ) : (
        connections.map((c) => (
          <Card key={c.id} className="mt-4">
            <div className="flex items-center gap-3">
              <BankTile initials={c.initials} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-body font-bold">{c.title}</p>
                <p
                  className={cx(
                    "mt-0.5 flex items-center gap-1.5 text-callout",
                    c.state.kind === "active" ? "text-muted" : "text-warning",
                  )}
                >
                  {c.state.kind === "active" && (
                    <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-positive" />
                  )}
                  <span className="truncate">{pending && c.state.kind !== "expired" ? "Wird abgerufen …" : c.status}</span>
                </p>
              </div>
              {c.state.kind !== "expired" ? (
                <button
                  type="button"
                  onClick={() => sync(false)}
                  disabled={pending}
                  aria-label="Jetzt abrufen"
                  className={cx(
                    "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-ink transition hover:bg-line disabled:opacity-60",
                    focusRing,
                  )}
                >
                  <IconRefresh className={cx("h-5 w-5", pending && "animate-spin motion-reduce:animate-none")} />
                </button>
              ) : (
                <RenewButton bank={c.bank} />
              )}
            </div>
            <ul className="mt-3">
              {c.accounts.map((a) => (
                <li key={a.id} className="border-t border-line">
                  <button
                    type="button"
                    onClick={() => setEditing(a)}
                    aria-label={`${a.label}: ${a.roleLabel}. Ändern`}
                    className={cx("flex min-h-14 w-full items-center gap-3 py-2 text-left", focusRing)}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold">{a.label}</span>
                      {a.iban && <span className="block text-callout tabular-nums text-muted">{a.iban}</span>}
                    </span>
                    <span
                      className={cx(
                        "shrink-0 rounded-full px-3 py-1.5 text-callout font-semibold",
                        a.role === "UNUSED" ? "bg-sunken text-muted" : "bg-sunken text-accent",
                      )}
                    >
                      {a.roleLabel}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {c.state.kind === "expiring" && (
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
                <p className="min-w-0 text-callout text-muted">
                  Ohne Verlängerung kommen ab dem {c.validUntilLabel} keine neuen Umsätze mehr.
                </p>
                <RenewButton bank={c.bank} label="Jetzt verlängern" />
              </div>
            )}
          </Card>
        ))
      )}
      {connections.some((c) => c.accounts.length > 1) && (
        <p className="mt-3 px-1 text-callout text-muted">
          Tippe auf ein Konto, um festzulegen, wofür es da ist. Umbuchungen zwischen deinen Konten erkennt die App selbst.
        </p>
      )}
      {editing && (
        <AccountRoleSheet
          account={editing}
          savingsAccounts={savingsAccounts}
          onClose={() => setEditing(null)}
          onSaved={(text) => toast.show({ text })}
        />
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}

/** Starts a new bank approval for the same bank (renewal keeps the accounts). */
export function RenewButton({
  bank,
  urgent = true,
  label = "Verlängern",
  primary = false,
}: {
  bank: string;
  urgent?: boolean;
  label?: string;
  /** The filled accent button, for the one action of a hint. */
  primary?: boolean;
}) {
  const [state, formAction, pending] = useActionState<ConnectState, FormData>(startBankConnection, {
    status: "idle",
  });
  // No passkey yet: the sheet sets one up, then goes on with the same bank.
  const [dismissed, setDismissed] = useState<ConnectState | null>(null);
  const needsPasskey = state.status === "passkey" && state !== dismissed;
  return (
    <>
      <form action={formAction} className="shrink-0">
        <input type="hidden" name="bank" value={bank} />
        <input type="hidden" name="country" value="DE" />
        <Button
          type="submit"
          size="sm"
          variant={primary ? "primary" : "secondary"}
          disabled={pending}
          className={urgent && !primary ? "text-warning" : undefined}
          title={state.status === "error" ? state.message : undefined}
        >
          {pending ? "…" : label}
        </Button>
        {state.status === "error" && (
          <p role="alert" className="sr-only">
            {state.message}
          </p>
        )}
      </form>
      {needsPasskey && (
        <ConnectSheet open onClose={() => setDismissed(state)} hasCredential hasPasskey={false} bank={bank} />
      )}
    </>
  );
}

function ConnectPrompt({ hasCredential, hasPasskey }: { hasCredential: boolean; hasPasskey: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Card padding="lg" className="mt-4">
      <h2 className="text-section">Umsätze automatisch holen</h2>
      <p className="mt-1.5 text-callout text-muted">
        Verbinde dein Bankkonto, dann landen neue Umsätze von selbst hier. Die App kann nur lesen, nichts überweisen.
      </p>
      <Button size="lg" block className="mt-4" onClick={() => setOpen(true)}>
        Bank verbinden
      </Button>
      {open && (
        <ConnectSheet open onClose={() => setOpen(false)} hasCredential={hasCredential} hasPasskey={hasPasskey} />
      )}
    </Card>
  );
}

/** Shows the outcome of the bank approval once, then drops `?bank=` from the URL. */
export function CallbackToast({ show }: { show: (m: { text: string }) => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const outcome = params.get("bank");

  useEffect(() => {
    if (!outcome) return;
    const message = CALLBACK_MESSAGE[outcome];
    if (message) show({ text: message.text });
    const rest = new URLSearchParams(params);
    rest.delete("bank");
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [outcome, params, pathname, router, show]);

  return null;
}
