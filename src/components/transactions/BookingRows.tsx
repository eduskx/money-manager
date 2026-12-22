"use client";

// Rows of the booking detail sheet: a card of settings or of options.

import Link from "next/link";
import type { ReactNode } from "react";

import { IconCheck, IconChevronRight } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

export const rowClass = "flex min-h-14 w-full min-w-0 items-center gap-3 rounded-field px-4 py-2";

export function Group({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return <div className={cx("mt-3 divide-y divide-line rounded-card", accent ? "bg-accent/12" : "bg-sunken")}>{children}</div>;
}

/** Name left, current value right; opens its choice. */
export function SettingRow({
  label,
  value,
  accent = false,
  busy,
  onClick,
}: {
  label: string;
  value?: string;
  /** The value stands out ("Wiederholt sich"). */
  accent?: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" disabled={busy} onClick={onClick} className={cx(rowClass, "text-left", focusRing)}>
      <span className="shrink-0 text-body font-semibold">{label}</span>
      <span className={cx("min-w-0 flex-1 truncate text-right text-body", accent ? "font-bold text-accent" : "text-muted")}>
        {value}
      </span>
      <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </button>
  );
}

export function OptionRow({
  icon,
  label,
  selected,
  more = false,
  busy,
  onClick,
}: {
  icon?: string;
  label: string;
  selected: boolean;
  /** Another choice follows. */
  more?: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={busy}
      onClick={onClick}
      className={cx(rowClass, "text-left", focusRing)}
    >
      {icon && (
        <span aria-hidden className="w-6 shrink-0 text-center text-lg">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-body font-semibold">{label}</span>
      {selected && <IconCheck className="h-5 w-5 shrink-0 text-accent [stroke-width:2.6]" />}
      {more && <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />}
    </button>
  );
}

/** A row that leads to another page: name left, a number right. */
export function GroupLink({
  href,
  label,
  value,
  onClick,
}: {
  href: string;
  label: string;
  value?: ReactNode;
  onClick?: () => void;
}) {
  return (
    <Link href={href} onClick={onClick} className={cx(rowClass, focusRing)}>
      <span className="min-w-0 flex-1 truncate text-body font-semibold">{label}</span>
      {value !== undefined && <span className="shrink-0 text-body text-muted tabular-nums">{value}</span>}
      <IconChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </Link>
  );
}
