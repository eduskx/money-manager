import type { ButtonHTMLAttributes } from "react";

import { focusRing } from "./Button";
import { cx } from "./cx";

type SwitchProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "role" | "aria-checked" | "onChange"> & {
  checked: boolean;
  onChange: (next: boolean) => void;
};

/**
 * On/off switch (role="switch"), for settings that act at once. The visible
 * track is 52 × 32 px; the button around it keeps the 44 px touch target.
 * Name it with aria-label or aria-labelledby.
 */
export function Switch({ checked, onChange, className, disabled, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "grid min-h-11 min-w-13 shrink-0 place-items-center rounded-full disabled:opacity-50",
        focusRing,
        className,
      )}
      {...rest}
    >
      <span
        aria-hidden
        className={cx(
          "relative h-8 w-13 rounded-full transition-colors duration-(--motion-fast) ease-standard",
          checked ? "bg-accent" : "bg-faint",
        )}
      >
        <span
          className={cx(
            "absolute top-1 left-1 h-6 w-6 rounded-full bg-surface shadow-sm",
            "transition-transform duration-(--motion-fast) ease-standard",
            checked && "translate-x-5",
          )}
        />
      </span>
    </button>
  );
}
