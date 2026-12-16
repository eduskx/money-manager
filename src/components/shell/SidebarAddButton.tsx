"use client";

import { IconPlus } from "@/components/icons";
import { Button } from "@/components/ui";

import { useQuickAdd } from "./useQuickAdd";

/** Desktop counterpart of the FAB, at the foot of the sidebar. */
export function SidebarAddButton() {
  const quickAdd = useQuickAdd();
  return (
    <>
      <Button block className="mt-auto" onClick={quickAdd.openSheet}>
        <IconPlus className="h-5 w-5" />
        Neuer Eintrag
      </Button>
      {quickAdd.ui}
    </>
  );
}
