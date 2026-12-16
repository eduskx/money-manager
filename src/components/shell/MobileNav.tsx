"use client";

import { TabBar } from "@/components/ui";

import { NAV_ITEMS } from "./nav-items";
import { useQuickAdd } from "./useQuickAdd";

/**
 * Floating tab bar on phones and tablets; the sidebar takes over from lg.
 * The FAB beside it opens the add sheet (hidden for viewers).
 */
export function MobileNav({ canAdd }: { canAdd: boolean }) {
  const quickAdd = useQuickAdd();
  return (
    <div className="lg:hidden">
      <TabBar items={NAV_ITEMS} onAdd={canAdd ? quickAdd.openSheet : undefined} addLabel="Neuer Eintrag" />
      {canAdd && quickAdd.ui}
    </div>
  );
}
