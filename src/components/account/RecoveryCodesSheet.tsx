"use client";

import { useState } from "react";

import { Sheet } from "@/components/ui";
import { createRecoveryCodes } from "@/lib/security-actions";

import { ConfirmPassword } from "./ConfirmPassword";
import { RecoveryCodeList } from "./RecoveryCodeList";

export function RecoveryCodesSheet({
  open,
  onClose,
  codesLeft,
  email,
}: {
  open: boolean;
  onClose: () => void;
  codesLeft: number;
  email: string;
}) {
  const [codes, setCodes] = useState<string[] | null>(null);

  function close() {
    setCodes(null);
    onClose();
  }

  async function create(password: string): Promise<string | undefined> {
    const result = await createRecoveryCodes(password);
    if ("error" in result) return result.error;
    setCodes(result.codes);
  }

  return (
    <Sheet open={open} onClose={close} title={codes ? "Deine Wiederherstellungscodes" : "Wiederherstellungscodes"}>
      {codes ? (
        <RecoveryCodeList codes={codes} email={email} onDone={close} />
      ) : (
        <ConfirmPassword
          label={codesLeft > 0 ? "Neue Codes erstellen" : "Codes erstellen"}
          pendingLabel="Wird erstellt …"
          onConfirm={create}
        >
          <p className="text-body text-muted">
            Mit einem Code kommst du wieder in dein Konto, wenn du dein Passwort vergessen hast oder das
            Gerät mit dem Passkey weg ist.
            {codesLeft > 0 && ` Du hast noch ${codesLeft}. Neue Codes ersetzen die alten.`}
          </p>
        </ConfirmPassword>
      )}
    </Sheet>
  );
}
