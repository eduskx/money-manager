"use client";

import { TabBar } from "@/components/ui";

import { NAV_ITEMS } from "./nav-items";

/** Floating tab bar on phones and tablets; the sidebar takes over from lg. */
export function MobileNav() {
  return (
    <div className="lg:hidden">
      <TabBar items={NAV_ITEMS} />
    </div>
  );
}
