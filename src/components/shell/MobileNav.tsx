"use client";

import { TabBar } from "@/components/ui";

import { NAV_ITEMS } from "./nav-items";
import { useMonthHref } from "./useMonthHref";
import { useQuickAdd } from "./useQuickAdd";

/**
 * Floating tab bar on phones and tablets; the sidebar takes over from lg.
 * The FAB beside it opens the add sheet (hidden for viewers). Tabs keep the
 * month chosen in the month chip.
 */
export function MobileNav({ canAdd }: { canAdd: boolean }) {
  const quickAdd = useQuickAdd();
  const monthHref = useMonthHref();
  return (
    <div className="lg:hidden">
      <TabBar
        items={NAV_ITEMS}
        hrefFor={monthHref}
        onAdd={canAdd ? quickAdd.openSheet : undefined}
        addLabel="Neuer Umsatz"
      />
      {canAdd && quickAdd.ui}
    </div>
  );
}
