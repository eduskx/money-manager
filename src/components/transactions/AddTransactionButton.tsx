"use client";

import { IconPlus } from "@/components/icons";
import { useQuickAdd } from "@/components/shell/useQuickAdd";
import { Button } from "@/components/ui";

/**
 * "Umsatz hinzufügen" for cash and other bookings the bank doesn't bring
 * (replaced the FAB, Edu 2026-12-18). Opens the add sheet for the month
 * the page shows.
 */
export function AddTransactionButton() {
  const quickAdd = useQuickAdd();
  return (
    <>
      <Button variant="outline" size="sm" onClick={quickAdd.openSheet} aria-label="Umsatz hinzufügen">
        <IconPlus className="h-5 w-5" />
        Umsatz
      </Button>
      {quickAdd.ui}
    </>
  );
}
