"use client";

import { useActionState, useState } from "react";

import { MAX_IMPORT_BYTES } from "@/lib/import";
import { importTransactions, type ImportState } from "@/lib/transaction-actions";
import { Button, cx, focusRing, Sheet } from "@/components/ui";

const SOURCE_NAME = { "dkb-giro": "DKB Girokonto", "dkb-card": "DKB Kreditkarte", paypal: "PayPal" } as const;

/**
 * "CSV importieren": pick the bank's export, upload, see what happened.
 * Parsing and dedup run on the server; a file that comes twice adds nothing.
 */
export function ImportButton({
  variant = "outline",
  block = false,
  showSample = false,
}: {
  variant?: "primary" | "outline" | "secondary";
  block?: boolean;
  /** Guests get a sample file to try it with. */
  showSample?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} block={block} size={block ? "md" : "sm"} onClick={() => setOpen(true)}>
        CSV importieren
      </Button>
      {/* Remount on every open: a fresh form and no old result. */}
      {open && <ImportSheet onClose={() => setOpen(false)} showSample={showSample} />}
    </>
  );
}

function ImportSheet({ onClose, showSample }: { onClose: () => void; showSample: boolean }) {
  const [state, formAction, pending] = useActionState<ImportState, FormData>(importTransactions, { status: "idle" });
  const [fileName, setFileName] = useState<string | null>(null);
  const [tooBig, setTooBig] = useState(false);

  return (
    <Sheet open onClose={onClose} title="Umsätze importieren">
      {state.status === "done" ? (
        <ImportResult state={state} onClose={onClose} />
      ) : (
        <form action={formAction}>
          <p className="mx-1 text-callout text-muted">
            Lade den CSV-Export deiner Bank hoch. Schon importierte Umsätze erkennt Monatsblick und übernimmt sie
            nicht doppelt.
          </p>

          <label
            className={cx(
              "mt-4 flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-tile border-2 border-dashed border-line px-4 py-5 text-center",
              "hover:border-accent focus-within:border-accent",
            )}
          >
            <span className="text-body font-semibold">{fileName ?? "Datei auswählen"}</span>
            <span className="text-caption text-muted">{fileName ? "Tippen, um eine andere zu wählen" : "CSV, höchstens 1,5 MB"}</span>
            <input
              type="file"
              name="file"
              accept=".csv,text/csv"
              required
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setFileName(file?.name ?? null);
                setTooBig(Boolean(file && file.size > MAX_IMPORT_BYTES));
              }}
            />
          </label>

          {(tooBig || state.status === "error") && (
            <p role="alert" className="mt-3 text-callout text-red-700 dark:text-red-400">
              {tooBig ? "Die Datei ist zu groß. Exportiere einen kürzeren Zeitraum (z. B. ein Jahr)." : state.status === "error" && state.message}
            </p>
          )}

          <Button type="submit" size="lg" block className="mt-4" disabled={pending || !fileName || tooBig}>
            {pending ? "Wird importiert …" : "Importieren"}
          </Button>

          <details className="mt-5 rounded-tile bg-sunken px-4 py-1">
            <summary className={cx("min-h-11 cursor-pointer py-2.5 text-callout font-semibold", focusRing)}>
              Wo finde ich die Datei?
            </summary>
            <ul className="mb-3 flex list-disc flex-col gap-1.5 pl-5 text-callout text-muted">
              <li>
                <strong className="text-ink">DKB:</strong> Konto öffnen, Umsätze, oben „Herunterladen“ als CSV. Geht
                für Girokonto und Kreditkarte.
              </li>
              <li>
                <strong className="text-ink">PayPal:</strong> Aktivitäten, „Kontoauszüge“, „Aktivitäten herunterladen“
                als CSV.
              </li>
            </ul>
          </details>

          {showSample && (
            <p className="mt-4 text-center text-callout text-muted">
              Keine Datei zur Hand?{" "}
              <a href="/beispiel-umsaetze.csv" download className={cx("font-semibold text-accent underline-offset-2 hover:underline", focusRing)}>
                Beispieldatei laden
              </a>
            </p>
          )}
        </form>
      )}
    </Sheet>
  );
}

function ImportResult({ state, onClose }: { state: Extract<ImportState, { status: "done" }>; onClose: () => void }) {
  const s = state.summary;
  const rows = [
    { label: "Neu", value: s.added },
    { label: "Automatisch zugeordnet", value: s.autoAssigned },
    { label: "Mit PayPal abgeglichen", value: s.reconciled },
    { label: "Schon vorhanden", value: s.duplicates },
    { label: "Übersprungen (vorgemerkt)", value: s.skipped },
  ].filter((r) => r.value > 0 || r.label === "Neu");
  const toReview = s.toReview;

  return (
    <div role="status">
      <p className="mx-1 text-callout text-muted">{SOURCE_NAME[s.source]}</p>
      <p className="mx-1 mt-1 text-headline">
        {s.added === 0 ? "Nichts Neues dabei" : `${s.added} ${s.added === 1 ? "Umsatz" : "Umsätze"} importiert`}
      </p>
      <dl className="mt-4 flex flex-col divide-y divide-line rounded-tile bg-sunken px-4">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-11 items-center justify-between gap-3">
            <dt className="text-callout">{r.label}</dt>
            <dd className="text-callout font-bold tabular-nums">{r.value}</dd>
          </div>
        ))}
      </dl>
      <Button size="lg" block className="mt-5" onClick={onClose}>
        {toReview > 0 ? `${toReview} zu prüfen` : "Fertig"}
      </Button>
    </div>
  );
}
