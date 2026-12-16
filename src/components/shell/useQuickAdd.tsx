"use client";

import { useCallback, useEffect, useState } from "react";

import { QuickAddSheet } from "./QuickAddSheet";

/**
 * State of the add sheet plus its "Eintrag gespeichert" toast. Used by the
 * tab bar's FAB and by the sidebar button, which each own one sheet.
 */
export function useQuickAdd() {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(false), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const onSaved = useCallback(() => {
    setOpen(false);
    setToast(true);
  }, []);

  const ui = (
    <>
      <QuickAddSheet open={open} onClose={() => setOpen(false)} onSaved={onSaved} />
      <div aria-live="polite" className="pointer-events-none fixed inset-x-5 top-[max(1.5rem,env(safe-area-inset-top))] z-50 flex justify-center">
        {toast && (
          <div className="flex min-h-13 items-center gap-2.5 rounded-full bg-ink px-5 font-ui text-body font-semibold text-canvas shadow-float animate-fade-in">
            <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12 5 5 9-10" />
            </svg>
            Eintrag gespeichert
          </div>
        )}
      </div>
    </>
  );

  return { openSheet: () => setOpen(true), ui };
}
