import Link from "next/link";
import type { ReactNode } from "react";

import { IconChevronRight } from "@/components/icons";

import { focusRing } from "./Button";
import { cx } from "./cx";

/**
 * One tappable line of a grouped card (settings-style list): icon, label,
 * chevron. Group several in `<LinkRows>`; the divider sits between them.
 */
export function LinkRow({
  href,
  icon,
  children,
  tone = "default",
}: {
  href: string;
  icon?: ReactNode;
  children: ReactNode;
  /** "warning" colors the label, e.g. for a bank approval that ends soon. */
  tone?: "default" | "warning";
}) {
  return (
    <li className="border-line not-first:border-t">
      <Link
        href={href}
        className={cx(
          "-mx-2 flex min-h-14 items-center gap-3 rounded-tile px-2 py-3",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-sunken",
          focusRing,
        )}
      >
        {icon && <span className="grid shrink-0 place-items-center text-muted">{icon}</span>}
        <span className={cx("min-w-0 flex-1 truncate text-body", tone === "warning" && "text-warning")}>
          {children}
        </span>
        <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
      </Link>
    </li>
  );
}

/** A card holding `<LinkRow>`s. */
export function LinkRows({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <ul className={cx("min-w-0 rounded-card bg-surface px-4 text-ink", className)}>{children}</ul>
  );
}
