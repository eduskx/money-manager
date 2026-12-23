"use client";

import { Suspense, useActionState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { NextField } from "@/components/NextField";
import { register } from "@/lib/actions";
import { inviteTokenFromPath } from "@/lib/invite-path";
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from "@/lib/password-rules";
import {
  fieldClass,
  labelClass,
  primaryButton,
  tile,
} from "@/components/styles";

export default function RegisterPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className={`${tile} w-full max-w-sm sm:p-8`}>
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-lg font-bold text-on-accent"
          >
            €
          </span>
          <div>
            <h1 className="text-2xl font-semibold text-ink">Konto erstellen</h1>
            <p className="text-sm text-muted">
              Leg los und behalte deine Finanzen im Blick.
            </p>
          </div>
        </div>

        <Suspense fallback={null}>
          <RegisterForm />
        </Suspense>

        <p className="mt-6 text-center text-sm text-muted">
          Schon registriert?{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Anmelden
          </Link>
        </p>
      </div>
    </main>
  );
}

/** Accounts exist by invitation only. The action checks the link itself,
 *  this only spares a visitor without one from filling in the form. */
function RegisterForm() {
  const invited = inviteTokenFromPath(useSearchParams().get("next")) !== null;
  const [errorMessage, formAction, isPending] = useActionState(
    register,
    undefined,
  );

  if (!invited) {
    return (
      <div className="mt-6">
        <p className="text-sm text-ink">
          Ein Konto bekommst du nur über einen Einladungslink. Bitte jemanden
          darum, der Monatsblick schon nutzt.
        </p>
        <p className="mt-2 text-sm text-muted">
          Nur mal ansehen? Auf der Anmeldeseite kommst du als Gast hinein.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="mt-6 space-y-4">
      <NextField />
      <div>
        <label htmlFor="name" className={labelClass}>
          Name
        </label>
        <input
          id="name"
          name="name"
          type="text"
          required
          autoComplete="name"
          className={fieldClass}
        />
      </div>

      <div>
        <label htmlFor="email" className={labelClass}>
          E-Mail
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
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
          minLength={MIN_PASSWORD_LENGTH}
          autoComplete="new-password"
          className={fieldClass}
        />
        <p className="mt-1 text-xs text-muted">{PASSWORD_HINT}</p>
      </div>

      {errorMessage && (
        <p className="text-sm text-red-600 dark:text-red-400">
          {errorMessage}
        </p>
      )}

      <button
        type="submit"
        disabled={isPending}
        className={`${primaryButton} w-full`}
      >
        {isPending ? "Konto wird erstellt …" : "Konto erstellen"}
      </button>
    </form>
  );
}
