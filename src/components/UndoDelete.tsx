"use client";

import { createContext, useContext, useMemo, useTransition, type ReactNode } from "react";

import type { Deleted } from "@/lib/entry-undo";
import { undoDelete } from "@/lib/entry-undo-actions";
import { FAILED } from "@/lib/messages";
import { Toast, useToast } from "@/components/ui";

/** Long enough to notice a slip of the finger, read the toast and reach it. */
const UNDO_MS = 8000;

type Undo = { offer: (label: string, deleted: Deleted | null) => void; toast: ReactNode };

const UndoContext = createContext<Undo | null>(null);

function useUndo(): Undo {
  const undo = useContext(UndoContext);
  if (!undo) throw new Error("UndoDelete missing");
  return undo;
}

/** Call with what a delete action returned: offers "Rückgängig". */
export function useOfferUndo() {
  return useUndo().offer;
}

/**
 * Holds the "gelöscht · Rückgängig" toast for the rows below. A modal sheet
 * makes everything outside it unreachable, so a sheet shows the toast itself
 * (`UndoToast` among its children); `sheetOpen` false shows it on the page, so
 * closing the sheet does not take the way back along.
 */
export function UndoDelete({ sheetOpen = false, children }: { sheetOpen?: boolean; children: ReactNode }) {
  const { message, show, hide } = useToast();
  const [, startTransition] = useTransition();

  const undo = useMemo<Undo>(
    () => ({
      offer: (label, deleted) => {
        if (!deleted) return;
        const name = label ? `„${label}“` : "Eintrag";
        show({
          text: `${name} gelöscht`,
          ms: UNDO_MS,
          action: {
            label: "Rückgängig",
            onAction: () => {
              show({ text: "Wird zurückgeholt …", ms: UNDO_MS });
              startTransition(async () => {
                const restored = await undoDelete(deleted);
                show({ text: restored ? `${name} ist wieder da` : FAILED });
              });
            },
          },
        });
      },
      toast: <Toast message={message} onDismiss={hide} />,
    }),
    [message, show, hide],
  );

  return (
    <UndoContext.Provider value={undo}>
      {children}
      {!sheetOpen && undo.toast}
    </UndoContext.Provider>
  );
}

/** The toast inside an open sheet. */
export function UndoToast() {
  return useUndo().toast;
}
