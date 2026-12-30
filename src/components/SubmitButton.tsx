"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

import { cx, Spinner } from "@/components/ui";

/**
 * Submit button of a `<form action={…}>` that answers the tap at once: until
 * the server is done it is locked and a spinner takes the place of its
 * content. The content stays in the layout, so the button keeps its size.
 */
export function SubmitButton({ children, className, disabled, ...rest }: Omit<ComponentProps<"button">, "type">) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" disabled={disabled || pending} aria-busy={pending} className={cx("relative", className)}>
      <span className={cx("contents", pending && "invisible")}>{children}</span>
      {pending && (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner />
          <span className="sr-only">Einen Moment …</span>
        </span>
      )}
    </button>
  );
}
