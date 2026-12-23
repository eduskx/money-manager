"use client";

import { Suspense, useActionState, useLayoutEffect, useState, useTransition } from "react";
import Link from "next/link";
import { InlineScript } from "@/components/InlineScript";
import { NextField } from "@/components/NextField";
import { SecondFactorSheet } from "@/components/account/SecondFactorSheet";
import { usePasskeySignIn } from "@/components/account/usePasskeySignIn";
import { IconPasskey } from "@/components/icons";
import { loginAsGuest } from "@/lib/actions";
import { PASSKEY_DEVICE_JS, showPasskeyLogin, syncPasskeyLogin } from "@/lib/passkey-device";
import { authenticate, type SignInState } from "@/lib/sign-in-actions";
import {
  fieldClass,
  labelClass,
  primaryButton,
  secondaryButton,
  tile,
} from "@/components/styles";

const errorText = "text-sm text-red-700 dark:text-red-400";

/**
 * Two faces (Edu's pick A, 2026-12-23): a device with a passkey leads with
 * one big button, every other one shows the form. Both are in the static
 * page; an attribute on <html>, set before the first paint, picks one.
 */
export default function LoginPage() {
  const [state, formAction, isPending] = useActionState(authenticate, {} as SignInState);
  // Controlled: React empties a form after its action, but the second step
  // (recovery code) has to send both again.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The answer whose second step was closed; a new answer opens it again.
  const [dismissed, setDismissed] = useState<SignInState>();
  const passkey = usePasskeySignIn();

  // Eigener Zustand: Ein Fehler beim Gast-Zugang hat nichts mit einem
  // falschen Passwort zu tun und soll die Anmeldung nicht kommentieren.
  //
  // Kein useActionState wie oben, weil es hier kein Formular gibt – der Knopf
  // schickt nichts mit. Deshalb Transition + eigener Fehler-State.
  const [guestError, setGuestError] = useState<string>();
  const [guestPending, startGuest] = useTransition();

  useLayoutEffect(syncPasskeyLogin, []);

  function startGuestLogin() {
    setGuestError(undefined);
    startGuest(async () => {
      // Klappt es, endet der Aufruf im Redirect aufs Dashboard und die Zeile
      // danach wird nie erreicht.
      const error = await loginAsGuest();
      if (error) setGuestError(error);
    });
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <InlineScript html={PASSKEY_DEVICE_JS} />
      <div className={`${tile} w-full max-w-sm sm:p-8`}>
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-lg font-bold text-on-accent"
          >
            €
          </span>
          <div>
            <h1 className="text-2xl font-semibold text-ink">Monatsblick</h1>
            <p className="text-sm text-muted">
              Melde dich an, um deine Finanzen zu sehen.
            </p>
          </div>
        </div>

        <div className="mt-6 hidden in-data-passkey-device:block">
          <button
            type="button"
            onClick={passkey.signIn}
            disabled={passkey.pending}
            aria-describedby="passkey-hint"
            className={`${primaryButton} h-14 w-full gap-2.5 text-base`}
          >
            <IconPasskey className="h-6 w-6" />
            {passkey.pending ? "Anmelden …" : "Mit Passkey anmelden"}
          </button>
          <p id="passkey-hint" className="mt-2 text-center text-sm text-muted">
            Fingerabdruck, Gesicht oder Geräte-PIN
          </p>
          <button
            type="button"
            onClick={() => showPasskeyLogin(false)}
            className={`${secondaryButton} mt-5 w-full`}
          >
            Mit Passwort anmelden
          </button>
        </div>
        {/* Outside both faces: an unknown passkey switches to the form. */}
        {passkey.error && (
          <p role="alert" className={`mt-4 text-center ${errorText}`}>
            {passkey.error}
          </p>
        )}

        <form action={formAction} className="mt-6 space-y-4 in-data-passkey-device:hidden">
          <Suspense fallback={null}>
            <NextField />
          </Suspense>
          <div>
            <label htmlFor="email" className={labelClass}>
              E-Mail
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={fieldClass}
            />
          </div>

          <div>
            <label htmlFor="password" className={labelClass}>
              Passwort
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={fieldClass}
            />
          </div>

          {state.error && !state.secondFactor && (
            <p role="alert" className={errorText}>
              {state.error}
            </p>
          )}

          <button
            type="submit"
            disabled={isPending}
            className={`${primaryButton} w-full`}
          >
            {isPending ? "Anmelden …" : "Anmelden"}
          </button>
          <p className="text-center text-sm">
            <Link
              href="/passwort-vergessen"
              className="inline-flex min-h-11 items-center px-3 font-medium text-accent hover:underline"
            >
              Passwort vergessen?
            </Link>
          </p>
        </form>

        {/* Gast-Zugang: bewusst als Zweitweg abgesetzt, nicht als
            gleichwertige Alternative zum Anmelden. */}
        <div className="mt-4 flex items-center gap-3">
          <span className="h-px flex-1 bg-line" />
          <span className="text-xs font-medium uppercase tracking-wider text-faint">
            oder
          </span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <button
          type="button"
          onClick={startGuestLogin}
          disabled={guestPending}
          className={`${secondaryButton} mt-4 w-full`}
        >
          {guestPending ? "Wird vorbereitet …" : "Als Gast anmelden"}
        </button>
        <p className="mt-2 text-center text-xs text-faint">
          Einfach ausprobieren, ganz ohne E-Mail. Mit den Beispieldaten kannst
            du machen, was du willst.
        </p>
        {guestError && <p className={`mt-2 text-center ${errorText}`}>{guestError}</p>}

        <p className="mt-6 text-center text-sm text-muted">
          Noch kein Konto?{" "}
          <Link href="/register" className="font-medium text-accent hover:underline">
            Registrieren
          </Link>
        </p>
      </div>

      <SecondFactorSheet
        open={!!state.secondFactor && state !== dismissed}
        onClose={() => setDismissed(state)}
        email={email}
        password={password}
        error={state.error}
        action={formAction}
        pending={isPending}
        passkey={passkey}
      />
    </main>
  );
}
