"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";

import { assignTransaction, unassignTransaction } from "@/lib/transaction-actions";
import type { ColumnOption, ManualChoice } from "@/lib/transactions";
import { Toast, useToast } from "@/components/ui";

import { AssignSheet, type AssignTarget } from "./AssignSheet";
import { choiceLabel } from "./labels";

const FAILED: Record<string, string> = {
  "not-found": "Diesen Umsatz gibt es nicht mehr.",
  "no-month": "Diesen Monat gibt es noch nicht. Importiere zuerst die Vorlage.",
  "no-column": "Diese Kategorie gibt es in dem Monat nicht.",
};

/**
 * Assigning, shared by the inbox and the list: runs the action, hides the
 * row right away, and shows a toast with "Rückgängig". Also owns the sheet
 * with all options.
 */
export function useAssign() {
  const router = useRouter();
  const toast = useToast();
  const { show } = toast;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<AssignTarget | null>(null);
  const [busy, startBusy] = useTransition();

  const hide = (id: string, on: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const undo = useCallback(
    (id: string) => {
      startBusy(async () => {
        await unassignTransaction(id);
        hide(id, false);
        router.refresh();
      });
    },
    [router],
  );

  const assign = useCallback(
    (
      id: string,
      choice: ManualChoice,
      columns: readonly ColumnOption[] | null,
      opts: { month?: { year: number; month: number }; hideRow?: boolean } = {},
    ) => {
      if (opts.hideRow !== false) hide(id, true);
      startBusy(async () => {
        const result = await assignTransaction({ transactionId: id, choice, month: opts.month });
        if (!result.ok) {
          hide(id, false);
          show({ text: FAILED[result.reason] });
          return;
        }
        setSheet(null);
        const label = choiceLabel(choice, columns);
        const more = result.alsoAssigned > 0 ? ` · ${result.alsoAssigned} weitere automatisch` : "";
        show({
          text: `${label}${more}`,
          action: { label: "Rückgängig", onAction: () => undo(id) },
        });
        router.refresh();
      });
    },
    [router, show, undo],
  );

  const sheetUi = (
    <>
      <AssignSheet
        key={sheet?.id ?? "none"}
        target={sheet}
        busy={busy}
        onClose={() => setSheet(null)}
        onChoose={(choice, month) => {
          if (!sheet) return;
          assign(sheet.id, choice, sheet.columns, { month, hideRow: !sheet.assigned });
        }}
        onUnassign={() => {
          if (!sheet) return;
          const id = sheet.id;
          setSheet(null);
          startBusy(async () => {
            await unassignTransaction(id);
            show({ text: "Zurück bei „Zu prüfen“" });
            router.refresh();
          });
        }}
      />
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );

  return { assign, hidden, openSheet: setSheet, busy, ui: sheetUi };
}
