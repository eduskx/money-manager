"use client";

import { useActionState } from "react";

import { fieldClass, labelClass, primaryButton } from "@/components/styles";
import { register } from "@/lib/actions";
import { MIN_PASSWORD_LENGTH, PASSWORD_HINT } from "@/lib/password-rules";

/** Sign-up. `next` is the invite path: the action accepts nothing without it. */
export function RegisterForm({ next }: { next: string }) {
  const [errorMessage, formAction, isPending] = useActionState(register, undefined);

  return (
    <form action={formAction} className="mt-6 space-y-4">
      <input type="hidden" name="next" value={next} />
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
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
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
