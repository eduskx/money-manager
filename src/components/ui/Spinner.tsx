import { cx } from "./cx";

/** Small turning ring in the text color: something the person started is still running. */
export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("inline-block animate-spin rounded-full border-2 border-current border-r-transparent", className)}
    />
  );
}
