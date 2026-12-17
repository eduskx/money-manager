"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { IconPlus } from "@/components/icons";

import { focusRing } from "./Button";
import { cx } from "./cx";

export type TabItem = {
  href: string;
  label: string;
  icon: ReactNode;
  /** Matches only the exact path (for "/dashboard", which prefixes others). */
  exact?: boolean;
  /** Further sections that belong to this tab (e.g. the template under Budget). */
  matches?: ReadonlyArray<string>;
};

type TabBarProps = {
  items: ReadonlyArray<TabItem>;
  /** The floating add button next to the bar. */
  onAdd?: () => void;
  addLabel?: string;
  /** Overrides route-based highlighting (used by the component preview). */
  activeHref?: string;
  /** Rewrites a tab's link, e.g. to keep the chosen month. */
  hrefFor?: (href: string) => string;
};

const within = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(`${base}/`);

/** Whether the current path belongs to a navigation item (tab or sidebar). */
export function isNavItemActive(pathname: string, item: TabItem): boolean {
  if (item.matches?.some((base) => within(pathname, base))) return true;
  if (item.exact) return pathname === item.href;
  return within(pathname, item.href);
}

/**
 * Floating bottom navigation with the add button (FAB) beside it, in thumb
 * reach. Sits above the home indicator thanks to the safe-area inset.
 * Pages that use it need bottom padding (pb-32) so content can scroll free.
 */
export function TabBar({ items, onAdd, addLabel = "Umsatz hinzufügen", activeHref, hrefFor }: TabBarProps) {
  const pathname = usePathname();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pb-[calc(env(safe-area-inset-bottom)+1rem)] font-ui">
      <div className="mx-auto flex max-w-[430px] items-center gap-2 px-4">
        <nav
          aria-label="Hauptnavigation"
          className="pointer-events-auto flex h-16 min-w-0 flex-1 items-center rounded-full border border-line bg-surface px-1.5 shadow-float"
        >
          {items.map((item) => {
            const active = activeHref ? activeHref === item.href : isNavItemActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={hrefFor ? hrefFor(item.href) : item.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex min-h-13 min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-full text-micro",
                  "transition-colors duration-(--motion-fast) ease-standard",
                  focusRing,
                  active ? "font-bold text-accent" : "font-medium text-muted hover:text-ink",
                )}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            aria-label={addLabel}
            className={cx(
              "pointer-events-auto flex h-16 w-16 flex-none items-center justify-center rounded-full bg-accent text-on-accent shadow-float",
              "transition-transform duration-(--motion-fast) ease-standard active:scale-95",
              focusRing,
            )}
          >
            <IconPlus className="h-7 w-7" />
          </button>
        )}
      </div>
    </div>
  );
}
