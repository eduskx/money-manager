"use client";

import { useState, useTransition, type ReactNode } from "react";

import { Button, TextField, type ButtonVariant } from "@/components/ui";
import { FAILED } from "@/lib/messages";

/** The password once more, then `onConfirm`, which returns an error or nothing. */
export function ConfirmPassword({
  children,
  label,
  pendingLabel,
  danger = false,
  variant = "primary",
  onConfirm,
}: {
  /** What is about to happen. */
  children?: ReactNode;
  label: string;
  pendingLabel: string;
  danger?: boolean;
  variant?: ButtonVariant;
  onConfirm: (password: string) => Promise<string | undefined>;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(undefined);
        start(async () => {
          const failed = await onConfirm(password).catch(() => FAILED);
          setError(failed);
        });
      }}
    >
      {children}
      <TextField
        label="Aktuelles Passwort"
        type="password"
        required
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={error}
      />
      <Button
        type="submit"
        block
        variant={variant}
        disabled={pending}
        className={danger ? "bg-red-700! text-white! hover:bg-red-800!" : undefined}
      >
        {pending ? pendingLabel : label}
      </Button>
    </form>
  );
}
