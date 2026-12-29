"use client";

import { useState } from "react";

import { disconnectBank, removeBankCredential } from "@/lib/bank/actions";
import type { ConnectionView } from "@/lib/bank/view";
import { IconChevronRight } from "@/components/icons";
import { Card, cx, focusRing } from "@/components/ui";

import { ImportButton } from "@/components/transactions/ImportSheet";

import { BankTile } from "./BankTile";
import { RenewButton } from "./BankSync";
import { ConnectSheet } from "./ConnectSheet";
import { PushOptIn } from "./PushOptIn";

const rowButton = cx(
  "flex min-h-12 w-full items-center justify-between gap-3 text-left text-body font-semibold",
  focusRing,
);

const dangerButton = cx(
  "min-h-11 w-full rounded-field text-left text-body font-semibold text-red-600 transition",
  "hover:opacity-80 dark:text-red-400",
  focusRing,
);

/** Profil → "Bankverbindungen" (approved mockup): renew, disconnect, replace the key. */
export function BankSettings({
  connections,
  hasCredential,
  hasPasskey,
  pushKey,
}: {
  connections: ConnectionView[];
  hasCredential: boolean;
  hasPasskey: boolean;
  /** VAPID public key; null when Web Push is not set up on this deployment. */
  pushKey: string | null;
}) {
  const [sheet, setSheet] = useState<"connect" | "key" | null>(null);

  return (
    <section aria-labelledby="bank-heading" className="mt-6">
      <h2 id="bank-heading" className="mx-1 text-caption font-bold tracking-wide text-muted uppercase">
        Bankverbindungen
      </h2>

      {connections.map((c) => (
        <Card key={c.id} className="mt-3">
          <div className="flex items-start gap-3">
            <BankTile initials={c.initials} />
            <div className="min-w-0 flex-1">
              <p className="text-body font-bold">{c.bank}</p>
              {c.accounts.map((a, i) => (
                <p key={i} className="truncate text-callout text-muted">
                  {a.label}
                  {a.iban && ` · ${a.iban}`}
                </p>
              ))}
              <p className={cx("text-callout", c.state.kind === "active" ? "text-muted" : "text-warning")}>
                {c.state.kind === "expired" ? "Freigabe abgelaufen" : `Freigabe bis ${c.validUntilLabel}`}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
            <span className="text-body font-semibold">Freigabe verlängern</span>
            <RenewButton bank={c.bank} urgent={c.state.kind !== "active"} />
          </div>
          <form action={disconnectBank} className="mt-2 border-t border-line pt-2">
            <input type="hidden" name="connectionId" value={c.id} />
            <button
              type="submit"
              className={dangerButton}
              onClick={(e) => {
                if (!window.confirm(`Verbindung zur ${c.bank} trennen? Bereits geholte Umsätze bleiben erhalten.`))
                  e.preventDefault();
              }}
            >
              Verbindung trennen
            </button>
          </form>
        </Card>
      ))}

      {pushKey && connections.length > 0 && <PushOptIn publicKey={pushKey} />}

      <Card className="mt-3">
        {hasCredential ? (
          <>
            <p className="text-body font-bold">Deine Enable-Banking-App</p>
            <p className="text-callout text-muted">Schlüssel verschlüsselt gespeichert</p>
            {connections.length === 0 && (
              <button type="button" className={cx(rowButton, "mt-3 border-t border-line pt-3")} onClick={() => setSheet("connect")}>
                Bank verbinden
                <IconChevronRight className="h-4 w-4 text-faint" />
              </button>
            )}
            <button type="button" className={cx(rowButton, "mt-3 border-t border-line pt-3")} onClick={() => setSheet("key")}>
              Schlüssel ersetzen
              <IconChevronRight className="h-4 w-4 text-faint" />
            </button>
            <form action={removeBankCredential} className="mt-2 border-t border-line pt-2">
              <button
                type="submit"
                className={dangerButton}
                onClick={(e) => {
                  if (!window.confirm("App und alle Bankverbindungen entfernen? Bereits geholte Umsätze bleiben erhalten."))
                    e.preventDefault();
                }}
              >
                App und alle Verbindungen entfernen
              </button>
            </form>
          </>
        ) : (
          <button type="button" className={rowButton} onClick={() => setSheet("connect")}>
            Bank verbinden
            <IconChevronRight className="h-4 w-4 text-faint" />
          </button>
        )}
      </Card>
      <p className="mx-1 mt-3 text-callout text-muted">Bereits geholte Umsätze bleiben erhalten, wenn du trennst.</p>

      {/* The only place left for CSV import (review 2026-12-21): new users
          never see it, but PayPal's export is still what names the shop
          behind a "PayPal Europe" booking. */}
      <Card className="mt-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-body font-bold">Aus einer Datei</p>
          <p className="text-callout text-muted">CSV-Export von PayPal oder der DKB</p>
        </div>
        <ImportButton />
      </Card>

      {sheet && (
        <ConnectSheet
          open
          onClose={() => setSheet(null)}
          hasCredential={hasCredential}
          hasPasskey={hasPasskey}
          keyOnly={sheet === "key"}
        />
      )}
    </section>
  );
}
