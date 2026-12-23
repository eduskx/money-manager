"use client";

import { useActionState, useState, useTransition } from "react";

import { IconPasskey } from "@/components/icons";
import { Button, Sheet, TextField } from "@/components/ui";
import { updatePassword, type ProfileFormState } from "@/lib/actions";
import { FAILED } from "@/lib/messages";
import { askForPasskey } from "@/lib/passkey-client";
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from "@/lib/password-rules";
import { startConfirmation } from "@/lib/security-actions";

/** On success the action signs in again and redirects, which closes this. */
export function PasswordSheet({
  open,
  onClose,
  hasPasskey,
}: {
  open: boolean;
  onClose: () => void;
  hasPasskey: boolean;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Passwort ändern">
      {open && <PasswordForm hasPasskey={hasPasskey} />}
    </Sheet>
  );
}

function PasswordForm({ hasPasskey }: { hasPasskey: boolean }) {
  const [state, action, pending] = useActionState(updatePassword, {} as ProfileFormState);
  // Forgot the current one: a passkey proves who it is instead.
  const [withPasskey, setWithPasskey] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passkeyError, setPasskeyError] = useState<string>();
  const [asking, startAsking] = useTransition();
  const error = passkeyError ?? state.error;
  const busy = pending || asking;

  function submit(formData: FormData) {
    setPasskeyError(undefined);
    if (!withPasskey) return action(formData);
    // Checked here first, or the fingerprint would be asked for in vain.
    if (next !== confirm) return setPasskeyError("Die neuen Passwörter stimmen nicht überein.");
    startAsking(async () => {
      const request = await startConfirmation().catch(() => ({ error: FAILED }));
      if ("error" in request) return setPasskeyError(request.error);
      const device = await askForPasskey(request.options);
      if ("error" in device) return setPasskeyError(device.error);
      formData.set("passkey", JSON.stringify(device.answer));
      startAsking(() => action(formData));
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startAsking(() => submit(data));
      }}
      className="space-y-4"
    >
      {withPasskey ? (
        <p className="flex items-start gap-3 rounded-tile bg-sunken p-4 text-callout text-ink">
          <IconPasskey className="h-6 w-6 shrink-0 text-accent" />
          Dein altes Passwort brauchst du nicht. Beim Speichern bestätigst du mit deinem Passkey.
        </p>
      ) : (
        <div>
          <TextField
            label="Aktuelles Passwort"
            name="current"
            type="password"
            required
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          {hasPasskey && (
            <Button variant="ghost" size="sm" className="-ml-4" onClick={() => setWithPasskey(true)}>
              Vergessen? Passkey benutzen
            </Button>
          )}
        </div>
      )}
      <TextField
        label="Neues Passwort"
        name="next"
        type="password"
        required
        minLength={MIN_PASSWORD_LENGTH}
        autoComplete="new-password"
        hint={PASSWORD_HINT}
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <TextField
        label="Neues Passwort wiederholen"
        name="confirm"
        type="password"
        required
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-callout text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" block disabled={busy}>
        {busy ? "Wird geändert …" : "Passwort ändern"}
      </Button>
      <p className="text-caption text-muted">Danach sind alle anderen Geräte abgemeldet.</p>
    </form>
  );
}
