"use client";

import { useActionState, useState } from "react";
import Link from "next/link";

import { IconChevronLeft } from "@/components/icons";
import { fieldClass, labelClass, primaryButton, tile } from "@/components/styles";
import { PASSKEY_LOGIN_HREF } from "@/lib/passkey-device";
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from "@/lib/password-rules";
import { resetPasswordWithCode } from "@/lib/sign-in-actions";

/** A new password with a recovery code. No mail is involved (there is no mail service). */
export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(resetPasswordWithCode, {});
  // Controlled, so a typo in the code does not empty the other fields.
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-sm">
        <Link href="/login" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-accent">
          <IconChevronLeft className="h-4 w-4" />
          Anmelden
        </Link>
        <div className={`${tile} sm:p-8`}>
          <h1 className="text-2xl font-semibold text-ink">Neues Passwort</h1>
          <p className="mt-1 text-sm text-muted">
            Dafür brauchst du einen deiner Wiederherstellungscodes.
          </p>
          <form action={action} className="mt-5 space-y-4">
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
              <label htmlFor="code" className={labelClass}>
                Wiederherstellungscode
              </label>
              <input
                id="code"
                name="code"
                required
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={`${fieldClass} font-mono placeholder:text-faint`}
              />
            </div>
            <div>
              <label htmlFor="password" className={labelClass}>
                Neues Passwort
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                minLength={MIN_PASSWORD_LENGTH}
                autoComplete="new-password"
                aria-describedby="password-hint"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={fieldClass}
              />
              <p id="password-hint" className="mt-1 text-xs text-muted">
                {PASSWORD_HINT}
              </p>
            </div>
            {state.error && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-400">
                {state.error}
              </p>
            )}
            <button type="submit" disabled={pending} className={`${primaryButton} w-full`}>
              {pending ? "Wird gespeichert …" : "Passwort speichern"}
            </button>
          </form>
          <p className="mt-4 text-sm text-muted">
            Danach sind alle anderen Geräte abgemeldet, und der Code ist verbraucht.
          </p>
        </div>
        <p className="mt-2 text-center text-sm">
          <Link
            href={PASSKEY_LOGIN_HREF}
            className="inline-flex min-h-11 items-center px-3 font-medium text-accent hover:underline"
          >
            Ich habe noch einen Passkey
          </Link>
        </p>
      </div>
    </main>
  );
}
