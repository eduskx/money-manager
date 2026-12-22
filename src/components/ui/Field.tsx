import { useId, type ComponentProps, type InputHTMLAttributes } from "react";

import { cx } from "./cx";

type FieldProps = Omit<ComponentProps<"input">, "id"> & {
  label: string;
  /** Short help below the field. */
  hint?: string;
  /** Error text. Marks the field invalid and is announced with it. */
  error?: string;
};

/** Labelled text field: label above, 48 px field on the sunken surface. */
export function TextField({ label, hint, error, className, ...rest }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cx("min-w-0", className)}>
      <label htmlFor={id} className="block text-caption font-semibold text-muted">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cx(
          "mt-1.5 block min-h-12 w-full rounded-field border bg-sunken px-3.5 text-base text-ink",
          "placeholder:text-faint outline-none",
          "transition-[border-color,box-shadow] duration-(--motion-fast) ease-standard",
          "focus:border-accent focus:ring-2 focus:ring-accent/25",
          error ? "border-red-600 dark:border-red-400" : "border-line",
        )}
        {...rest}
      />
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-caption text-red-700 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-caption text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type AmountFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "inputMode" | "type"
> & {
  label: string;
  /**
   * Allow Excel-like formulas (=60+30). The numeric keypad has no operators,
   * so this switches the keyboard to text. Default: decimal keypad.
   */
  allowFormula?: boolean;
};

/** The big amount input of the add sheet (44 px digits, numeric keypad). */
export function AmountField({
  label,
  allowFormula = false,
  className,
  ...rest
}: AmountFieldProps) {
  const id = useId();
  return (
    <div className={cx("min-w-0", className)}>
      <label htmlFor={id} className="block text-caption font-semibold text-muted">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode={allowFormula ? "text" : "decimal"}
        autoComplete="off"
        placeholder="0,00"
        className={cx(
          "mt-1 block w-full rounded-field bg-transparent text-[2.75rem] font-extrabold leading-tight tracking-[-0.03em] text-ink tabular-nums",
          "placeholder:text-faint outline-none focus-visible:ring-2 focus-visible:ring-accent/25",
        )}
        {...rest}
      />
    </div>
  );
}
