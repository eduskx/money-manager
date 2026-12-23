"use client";

import { useState } from "react";

import { Button } from "@/components/ui";
import { recoveryCodesText } from "@/lib/recovery-code-format";

/** Fresh codes. The only moment they are readable: only hashes are stored. */
export function RecoveryCodeList({
  codes,
  email,
  onDone,
}: {
  codes: string[];
  email: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState<"yes" | "failed">();

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([recoveryCodesText(codes, email)], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "monatsblick-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <p className="text-body text-muted">
        Speichere sie im Passwort-Manager oder druck sie aus. Du siehst sie nur jetzt.
      </p>
      <ul className="mt-4 grid grid-cols-2 gap-2">
        {codes.map((code) => (
          <li
            key={code}
            className="rounded-field bg-sunken px-1 py-3 text-center font-mono text-callout font-semibold whitespace-nowrap text-ink"
          >
            {code}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" className="flex-1" onClick={copy}>
          {copied === "yes" ? "Kopiert" : "Kopieren"}
        </Button>
        <Button variant="outline" className="flex-1" onClick={download}>
          Herunterladen
        </Button>
      </div>
      <p role="status" className="sr-only">
        {copied === "yes" ? "Codes kopiert" : ""}
      </p>
      {copied === "failed" && (
        <p className="mt-2 text-caption text-red-700 dark:text-red-400">
          Kopieren ging nicht. Lade sie herunter oder schreib sie ab.
        </p>
      )}
      <div className="mt-4 rounded-tile bg-sunken p-4">
        <p className="text-body font-semibold text-ink">Jeder Code geht einmal</p>
        <p className="mt-1 text-callout text-muted">
          Wer einen Code hat, kann dein Passwort ändern. Zeig sie niemandem.
        </p>
      </div>
      <Button block className="mt-4" onClick={onDone}>
        Ich habe sie gespeichert
      </Button>
    </div>
  );
}
