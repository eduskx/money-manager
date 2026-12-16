import type { ButtonHTMLAttributes } from "react";

import { focusRing } from "./Button";
import { cx } from "./cx";

type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed"> & {
  selected?: boolean;
};

/** Selectable pill (category, date). Toggle semantics via aria-pressed. */
export function Chip({ selected = false, className, type = "button", ...rest }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cx(
        "inline-flex min-h-11 items-center rounded-full px-4 font-ui text-callout font-semibold",
        "transition-colors duration-(--motion-fast) ease-standard",
        focusRing,
        selected ? "bg-accent text-on-accent" : "bg-sunken text-ink hover:bg-line",
        className,
      )}
      {...rest}
    />
  );
}

type SegmentedOption<T extends string> = { value: T; label: string };

type SegmentedControlProps<T extends string> = {
  /** Accessible name of the group, e.g. "Art des Umsatzes". */
  label: string;
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

/** Two to three mutually exclusive options (Ausgabe | Einnahme). */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx("flex rounded-field bg-sunken p-[3px] font-ui", className)}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(o.value)}
            className={cx(
              "min-h-11 flex-1 rounded-[11px] text-callout font-bold",
              "transition-colors duration-(--motion-fast) ease-standard",
              focusRing,
              selected ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
