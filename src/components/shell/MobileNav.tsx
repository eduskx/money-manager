"use client";

import { usePathname } from "next/navigation";

import { TabBar } from "@/components/ui";

import { NAV_ITEMS } from "./nav-items";
import { useMonthHref } from "./useMonthHref";

/**
 * Floating tab bar on phones and tablets; the sidebar takes over from lg.
 * No FAB since Verlauf became the fifth tab (Edu, 2026-12-18): with bank
 * sync a manual booking is rare, so "Umsatz hinzufügen" lives in Umsätze.
 * Tabs keep the month chosen in the month chip.
 */
export function MobileNav() {
  const monthHref = useMonthHref();
  const pathname = usePathname();
  // The guided setup has its own buttons down here, and every step can be skipped.
  if (pathname === "/dashboard/einrichten") return null;
  return (
    <div className="lg:hidden">
      <TabBar items={NAV_ITEMS} hrefFor={monthHref} />
    </div>
  );
}
