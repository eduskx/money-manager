import type { ButtonHTMLAttributes } from "react";

import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

// Shared focus ring for every interactive base component.
export const focusRing =
  "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent font-bold hover:opacity-90",
  secondary: "bg-sunken text-ink font-semibold hover:bg-line",
  // Filled with a light ink tint, no border (Edu, 2026-12-18: thin outlines
  // looked dated). A tint of ink, not bg-sunken, so it reads on the canvas,
  // on cards and over a pattern, in every world, light and dark.
  outline: "bg-ink/7 text-ink font-semibold hover:bg-ink/12",
  ghost: "text-accent font-semibold hover:bg-sunken",
};

// All sizes keep the 44 px minimum touch target. The pill radius is
// rounded-full, so it follows the height like the prototype (24 px at 48 px).
const sizes: Record<ButtonSize, string> = {
  sm: "min-h-11 px-4 text-callout",
  md: "min-h-12 px-5 text-body",
  lg: "min-h-13 px-6 text-base",
};

type ButtonStyleOptions = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  className?: string;
};

/** Button classes, also for links that should look like a button. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  block = false,
  className,
}: ButtonStyleOptions = {}): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-full text-center font-ui",
    "transition-[background-color,border-color,opacity] duration-(--motion-fast) ease-standard",
    "disabled:pointer-events-none disabled:opacity-50",
    focusRing,
    variants[variant],
    sizes[size],
    block && "w-full",
    className,
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & ButtonStyleOptions;

export function Button({
  variant,
  size,
  block,
  className,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses({ variant, size, block, className })}
      {...rest}
    />
  );
}
