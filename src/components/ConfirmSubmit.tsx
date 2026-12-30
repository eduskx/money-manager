"use client";

import type { ReactNode } from "react";

import { SubmitButton } from "@/components/SubmitButton";
import { askConfirm, type ConfirmRequest } from "@/components/ui";

/**
 * Submit button of a `<form action={…}>` that asks first (`askConfirm`) and
 * only sends the form after a yes. For everything that deletes.
 */
export function ConfirmSubmit({
  confirm,
  children,
  className,
}: {
  confirm: ConfirmRequest;
  children: ReactNode;
  className?: string;
}) {
  return (
    <SubmitButton
      className={className}
      onClick={async (e) => {
        e.preventDefault();
        const button = e.currentTarget;
        // requestSubmit() sends no new click, so it can't ask again.
        if (await askConfirm(confirm)) button.form?.requestSubmit(button);
      }}
    >
      {children}
    </SubmitButton>
  );
}
