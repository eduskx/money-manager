"use client";

import { useActionState, useEffect, useId, useMemo, useState } from "react";

import {
  loadBankOptions,
  saveBankCredential,
  startBankConnection,
  type ConnectState,
  type CredentialState,
} from "@/lib/bank/actions";
import { bankInitials } from "@/lib/bank/view";
import { IconCheck, IconSearch } from "@/components/icons";
import { Button, cx, focusRing, Sheet, TextField } from "@/components/ui";

import { BankTile } from "./BankTile";

export type ConnectStep = "app" | "bank";

/**
 * "Bank verbinden" in two steps (approved mockup):
 * 1. The member's own Enable Banking app: application id + .pem key.
 *    Skipped when one is stored already.
 * 2. Pick the bank, then off to the bank's approval.
 * `keyOnly` shows only step 1 (Profil → "Schlüssel ersetzen").
 */
export function ConnectSheet({
  open,
  onClose,
  hasCredential,
  keyOnly = false,
}: {
  open: boolean;
  onClose: () => void;
  hasCredential: boolean;
  keyOnly?: boolean;
}) {
  const [step, setStep] = useState<ConnectStep>(hasCredential && !keyOnly ? "bank" : "app");
  const total = keyOnly ? 1 : 2;
  const title = step === "app" ? (keyOnly ? "Schlüssel ersetzen" : "Bank verbinden") : "Bank wählen";

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {!keyOnly && (
        <div className="mx-1">
          <p className="text-caption text-muted">
            Schritt {step === "app" ? 1 : 2} von {total}
          </p>
          <div aria-hidden className="mt-2 mb-4 flex gap-1.5">
            <span className="h-1 flex-1 rounded-full bg-accent" />
            <span className={cx("h-1 flex-1 rounded-full", step === "bank" ? "bg-accent" : "bg-line")} />
          </div>
        </div>
      )}
      {step === "app" ? (
        <AppStep onSaved={() => (keyOnly ? onClose() : setStep("bank"))} keyOnly={keyOnly} />
      ) : (
        <BankStep />
      )}
    </Sheet>
  );
}

function AppStep({ onSaved, keyOnly }: { onSaved: () => void; keyOnly: boolean }) {
  const [state, formAction, pending] = useActionState<CredentialState, FormData>(saveBankCredential, {
    status: "idle",
  });
  const [fileName, setFileName] = useState<string | null>(null);

  useEffect(() => {
    if (state.status === "saved") onSaved();
  }, [state, onSaved]);

  return (
    <form action={formAction}>
      <p className="mx-1 text-callout text-muted">
        Monatsblick liest dein Konto über deine eigene, kostenlose Enable-Banking-App. Die App kann nur lesen, nichts überweisen.
      </p>

      <details className="mt-3 rounded-tile bg-sunken px-4 py-1">
        <summary className={cx("min-h-11 cursor-pointer py-2.5 text-callout font-semibold", focusRing)}>
          So legst du sie an (5 Min.)
        </summary>
        <ol className="mb-3 flex list-decimal flex-col gap-1.5 pl-5 text-callout text-muted">
          <li>Auf enablebanking.com registrieren, Control Panel öffnen.</li>
          <li>
            „API applications“ → neue App, Umgebung <strong className="text-ink">Production</strong>.
          </li>
          <li>
            Redirect URL: <span className="break-all text-ink">https://monatsblick.vercel.app/api/bank/callback</span>
          </li>
          <li>Der Browser lädt die .pem-Datei herunter. Die brauchst du gleich.</li>
          <li>„Activate by linking accounts“ → deine Bank wählen und freigeben.</li>
        </ol>
      </details>

      <TextField
        label="Application ID"
        name="appId"
        required
        autoComplete="off"
        spellCheck={false}
        className="mt-4"
      />

      <p className="mt-4 text-caption font-semibold text-muted">Schlüsseldatei (.pem)</p>
      <label
        className={cx(
          "mt-1.5 flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-tile border-2 border-dashed border-line px-4 py-4 text-center",
          "hover:border-accent focus-within:border-accent",
        )}
      >
        {fileName ? (
          <span className="flex items-center gap-1.5 text-body font-semibold text-positive">
            <IconCheck className="h-4 w-4" />
            <span className="break-all">{fileName}</span>
          </span>
        ) : (
          <span className="text-body font-semibold">Datei auswählen</span>
        )}
        <span className="text-caption text-muted">wird verschlüsselt gespeichert</span>
        <input
          type="file"
          name="keyFile"
          accept=".pem,application/x-pem-file,text/plain"
          required
          className="sr-only"
          onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
        />
      </label>

      {state.status === "error" && (
        <p role="alert" className="mt-3 text-callout text-red-700 dark:text-red-400">
          {state.message}
        </p>
      )}

      <Button type="submit" size="lg" block className="mt-5" disabled={pending || !fileName}>
        {pending ? "Wird geprüft …" : keyOnly ? "Speichern" : "Weiter"}
      </Button>
    </form>
  );
}

function BankStep() {
  const [banks, setBanks] = useState<string[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [state, formAction, pending] = useActionState<ConnectState, FormData>(startBankConnection, {
    status: "idle",
  });
  const listId = useId();

  useEffect(() => {
    let alive = true;
    loadBankOptions("DE").then((names) => {
      if (!alive) return;
      if (names === null) {
        setLoadFailed(true);
        return;
      }
      setBanks(names);
      // DKB first if available: the bank this app was built around.
      setSelected((current) => current ?? (names.includes("DKB") ? "DKB" : null));
    });
    return () => {
      alive = false;
    };
  }, []);

  const visible = useMemo(() => {
    if (!banks) return [];
    const q = query.trim().toLowerCase();
    const matches = q ? banks.filter((b) => b.toLowerCase().includes(q)) : banks;
    return matches.slice(0, 50);
  }, [banks, query]);

  return (
    <form action={formAction}>
      <label className="relative block">
        <span className="sr-only">Bank suchen</span>
        <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-faint" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Bank suchen"
          aria-controls={listId}
          className="block min-h-12 w-full rounded-field border border-line bg-sunken pr-3.5 pl-11 text-base text-ink placeholder:text-faint outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
        />
      </label>

      <fieldset id={listId} className="mt-2 max-h-[40dvh] overflow-y-auto">
        <legend className="sr-only">Bank</legend>
        {loadFailed ? (
          <p role="alert" className="mx-1 py-4 text-callout text-red-700 dark:text-red-400">
            Enable Banking antwortet nicht. Prüfe deine Application ID und den Schlüssel im Profil.
          </p>
        ) : banks === null ? (
          <p className="mx-1 py-4 text-callout text-muted">Banken werden geladen …</p>
        ) : visible.length === 0 ? (
          <p className="mx-1 py-4 text-callout text-muted">Keine Bank gefunden.</p>
        ) : (
          visible.map((name) => (
            <label
              key={name}
              className="flex min-h-14 cursor-pointer items-center gap-3 border-b border-line py-2 last:border-b-0"
            >
              <BankTile initials={bankInitials(name)} />
              <span className="min-w-0 flex-1 truncate text-body font-semibold">{name}</span>
              <input
                type="radio"
                name="bank"
                value={name}
                checked={selected === name}
                onChange={() => setSelected(name)}
                className="h-5 w-5 shrink-0 accent-[var(--accent)]"
              />
            </label>
          ))
        )}
      </fieldset>
      <input type="hidden" name="country" value="DE" />

      <p className="mx-1 mt-4 text-callout text-muted">
        Du bestätigst gleich bei deiner Bank. Die Freigabe gilt bis zu 180 Tage, danach fragen wir dich nach einer
        Verlängerung.
      </p>

      {state.status === "error" && (
        <p role="alert" className="mt-3 text-callout text-red-700 dark:text-red-400">
          {state.message}
        </p>
      )}

      <Button type="submit" size="lg" block className="mt-4" disabled={pending || !selected}>
        {pending ? "Einen Moment …" : selected ? `Weiter zur ${selected}` : "Bank wählen"}
      </Button>
    </form>
  );
}
