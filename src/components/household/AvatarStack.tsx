import { cx } from "@/components/ui";

/**
 * Overlapping initials of a household's members (prototype C, header and
 * switcher). Decorative: the household name next to it carries the meaning,
 * so the stack is hidden from screen readers.
 */
export function AvatarStack({
  initials,
  ringClass = "border-canvas",
  className,
}: {
  initials: string[];
  /** Border color = the surface behind, so the circles look cut out. */
  ringClass?: string;
  className?: string;
}) {
  return (
    <span aria-hidden className={cx("flex shrink-0", className)}>
      {initials.map((initial, i) => (
        <span
          key={i}
          className={cx(
            "-mr-2.5 grid h-8 w-8 place-items-center rounded-full border-2 bg-sunken text-[13px] font-bold text-ink last:mr-0",
            ringClass,
          )}
        >
          {initial}
        </span>
      ))}
    </span>
  );
}
