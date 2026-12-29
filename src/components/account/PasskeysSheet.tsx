"use client";

import Link from "next/link";
import { useState } from "react";

import { IconPasskey } from "@/components/icons";
import { Button, buttonClasses, Sheet } from "@/components/ui";
import type { PasskeyView } from "@/lib/account-security";
import { settingsHref } from "@/lib/settings-tabs";
import { forgetPasskeyDevice } from "@/lib/passkey-device";
import { deletePasskey } from "@/lib/security-actions";

import { ConfirmPassword } from "./ConfirmPassword";
import { RecoveryCodeList } from "./RecoveryCodeList";
import { setUpPasskey } from "./setUpPasskey";

type Step =
  | { kind: "list" }
  | { kind: "add" }
  | { kind: "delete"; passkey: PasskeyView }
  | { kind: "codes"; codes: string[] };

const TITLE: Record<Step["kind"], string> = {
  list: "Passkeys",
  add: "Passkey einrichten",
  delete: "Passkey löschen",
  codes: "Deine Wiederherstellungscodes",
};

export function PasskeysSheet({
  open,
  onClose,
  passkeys,
  bankConnected,
  email,
}: {
  open: boolean;
  onClose: () => void;
  passkeys: PasskeyView[];
  /** The last passkey stays while a bank is connected. */
  bankConnected: boolean;
  email: string;
}) {
  const [step, setStep] = useState<Step>({ kind: "list" });

  const lastWithBank = bankConnected && passkeys.length === 1;

  function close() {
    setStep({ kind: "list" });
    onClose();
  }

  async function add(password: string): Promise<string | undefined> {
    const result = await setUpPasskey(password);
    if ("error" in result) return result.error;
    setStep(result.codes ? { kind: "codes", codes: result.codes } : { kind: "list" });
  }

  async function remove(id: string, password: string): Promise<string | undefined> {
    const failed = await deletePasskey(id, password);
    if (failed) return failed.error;
    // Without any passkey left the login page must not lead with one.
    if (passkeys.length === 1) forgetPasskeyDevice();
    setStep({ kind: "list" });
  }

  return (
    <Sheet open={open} onClose={close} title={TITLE[step.kind]}>
      {step.kind === "list" && (
        <>
          <p className="text-body text-muted">
            {passkeys.length === 0
              ? "Damit meldest du dich per Fingerabdruck, Gesicht oder Geräte-PIN an. Dein Passwort allein reicht dann nicht mehr."
              : "Dein Passwort allein reicht nicht mehr zum Anmelden."}
          </p>
          {passkeys.length > 0 && (
            <ul className="mt-4 rounded-tile bg-sunken px-4">
              {passkeys.map((p) => (
                <li key={p.id} className="flex min-h-16 items-center gap-3 border-line not-first:border-t">
                  <IconPasskey className="h-6 w-6 shrink-0 text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-semibold text-ink">{p.name}</span>
                    <span className="block text-caption text-muted">{p.note}</span>
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-mr-3 text-red-700! dark:text-red-400!"
                    aria-label={`${p.name} löschen`}
                    onClick={() => setStep({ kind: "delete", passkey: p })}
                  >
                    Löschen
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <Button block className="mt-5" onClick={() => setStep({ kind: "add" })}>
            {passkeys.length === 0 ? "Passkey einrichten" : "Weiteres Gerät hinzufügen"}
          </Button>
        </>
      )}

      {step.kind === "add" && (
        <ConfirmPassword label="Weiter" pendingLabel="Folge deinem Gerät …" onConfirm={add}>
          <p className="text-body text-muted">
            Gib erst dein Passwort ein. Danach fragt dein Gerät nach Fingerabdruck, Gesicht oder PIN.
          </p>
        </ConfirmPassword>
      )}

      {step.kind === "delete" && lastWithBank && (
        <>
          <p className="text-body text-muted">
            Das ist dein letzter Passkey, und deine Bank ist noch verbunden. Richte erst einen neuen ein oder trenn die
            Bank.
          </p>
          <Button size="lg" block className="mt-5" onClick={() => setStep({ kind: "add" })}>
            Neuen Passkey einrichten
          </Button>
          <Link
            href={settingsHref("bank")}
            onClick={close}
            className={buttonClasses({ variant: "outline", size: "lg", block: true, className: "mt-3" })}
          >
            Zu den Bankverbindungen
          </Link>
        </>
      )}

      {step.kind === "delete" && !lastWithBank && (
        <ConfirmPassword
          label="Löschen"
          pendingLabel="Wird gelöscht …"
          danger
          onConfirm={(password) => remove(step.passkey.id, password)}
        >
          <p className="text-body text-muted">
            Mit „{step.passkey.name}“ kannst du dich dann nicht mehr anmelden.
            {passkeys.length === 1 && " Es ist dein letzter Passkey. Danach reicht wieder dein Passwort allein."}
          </p>
        </ConfirmPassword>
      )}

      {step.kind === "codes" && <RecoveryCodeList codes={step.codes} email={email} onDone={close} />}
    </Sheet>
  );
}
