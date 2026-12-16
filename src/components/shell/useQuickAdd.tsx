"use client";

import { useCallback, useState } from "react";

import { Toast, useToast } from "@/components/ui";

import { QuickAddSheet } from "./QuickAddSheet";

/**
 * State of the add sheet plus its "Umsatz gespeichert" toast. Used by the
 * tab bar's FAB and by the sidebar button, which each own one sheet.
 */
export function useQuickAdd() {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const { show } = toast;

  const onSaved = useCallback(() => {
    setOpen(false);
    show({ text: "Umsatz gespeichert" });
  }, [show]);

  const ui = (
    <>
      <QuickAddSheet open={open} onClose={() => setOpen(false)} onSaved={onSaved} />
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );

  return { openSheet: () => setOpen(true), ui };
}
