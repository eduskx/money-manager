"use client";

import { Suspense } from "react";

import { NextField } from "@/components/NextField";
import { IconPasskey } from "@/components/icons";
import { Button, Sheet, TextField } from "@/components/ui";

import type { PasskeySignIn } from "./usePasskeySignIn";

/** After the right password on an account with a passkey: passkey or code. */
export function SecondFactorSheet({
  open,
  onClose,
  email,
  password,
  error,
  action,
  pending,
  passkey,
}: {
  open: boolean;
  onClose: () => void;
  email: string;
  password: string;
  error?: string;
  action: (formData: FormData) => void;
  pending: boolean;
  passkey: PasskeySignIn;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Bist du es wirklich?">
      <p className="text-body text-muted">
        Dein Passwort stimmt. Bestätige noch mit deinem Passkey, dass du es bist. Er kann auch auf
        deinem Handy liegen.
      </p>
      <Button size="lg" block className="mt-4" onClick={passkey.signIn} disabled={passkey.pending}>
        <IconPasskey className="h-6 w-6" />
        {passkey.pending ? "Anmelden …" : "Passkey benutzen"}
      </Button>
      {passkey.error && (
        <p role="alert" className="mt-2 text-center text-callout text-red-700 dark:text-red-400">
          {passkey.error}
        </p>
      )}

      <div className="mt-5 flex items-center gap-3 text-caption text-muted">
        <span className="h-px flex-1 bg-line" />
        oder
        <span className="h-px flex-1 bg-line" />
      </div>

      <form action={action} className="mt-4 space-y-3">
        <Suspense fallback={null}>
          <NextField />
        </Suspense>
        <input type="hidden" name="email" value={email} />
        <input type="hidden" name="password" value={password} />
        <TextField
          label="Wiederherstellungscode"
          name="code"
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX-XXXX"
          error={error}
        />
        <Button type="submit" variant="outline" block disabled={pending}>
          {pending ? "Anmelden …" : "Mit Code anmelden"}
        </Button>
      </form>
    </Sheet>
  );
}
