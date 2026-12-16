import Link from "next/link";

import { cx, focusRing } from "@/components/ui";

import { SidebarAddButton } from "./SidebarAddButton";
import { SidebarNav } from "./SidebarNav";

/**
 * Desktop sidebar (prototype "Desktop"): brand, the four destinations and
 * the add button (hidden for viewers).
 * The household switcher stays in the page header on every screen size,
 * so there is exactly one place to change the household.
 */
export function Sidebar({ canAdd }: { canAdd: boolean }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r border-line bg-surface px-4 py-6 lg:flex">
      <Link
        href="/dashboard"
        className={cx("flex min-h-11 items-center gap-2.5 rounded-field px-2", focusRing)}
      >
        <span aria-hidden className="grid h-8 w-8 place-items-center rounded-[10px] bg-accent text-on-accent">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <circle cx="12" cy="12" r="8" />
            <path d="M12 4a8 8 0 0 1 8 8" />
          </svg>
        </span>
        <span className="text-lg font-extrabold tracking-tight text-ink">Monatsblick</span>
      </Link>
      <SidebarNav />
      {canAdd && <SidebarAddButton />}
    </aside>
  );
}
