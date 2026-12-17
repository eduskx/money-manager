"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cx, focusRing, isNavItemActive } from "@/components/ui";

import { NAV_ITEMS } from "./nav-items";
import { useMonthHref } from "./useMonthHref";

/** The same four destinations as the tab bar, as a vertical list (desktop). */
export function SidebarNav() {
  const pathname = usePathname();
  const monthHref = useMonthHref();
  return (
    <nav aria-label="Hauptnavigation" className="flex flex-col gap-0.5">
      {NAV_ITEMS.map((item) => {
        const active = isNavItemActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={monthHref(item.href)}
            aria-current={active ? "page" : undefined}
            className={cx(
              "flex min-h-11 items-center gap-3 rounded-field px-3 text-body",
              "transition-colors duration-(--motion-fast) ease-standard",
              focusRing,
              active ? "bg-sunken font-bold text-ink" : "font-medium text-muted hover:text-ink",
            )}
          >
            <span className={active ? "text-accent" : undefined}>{item.icon}</span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
