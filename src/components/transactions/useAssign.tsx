"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";

import { assignTransaction, splitTransaction, unassignTransaction, unsplitTransaction } from "@/lib/transaction-actions";
import type { ColumnOption, ManualChoice, SplitPartView } from "@/lib/transactions";
import { Toast, useToast } from "@/components/ui";

import { BookingSheet, type BookingHead } from "./BookingSheet";
import { SplitSheet, type SplitSheetTarget } from "./SplitSheet";
import { ASSIGN_FAILED, choiceLabel } from "./labels";
import { FAILED } from "@/lib/messages";
import { useSectionLabels } from "@/components/SectionLabelsProvider";

export type AssignTarget = BookingHead & {
  /** Assigned already; false = still in "Zu prüfen". */
  assigned: boolean;
  /** Opens at "Wiederholt sich" with "Als Rate" chosen (Raten sheet). */
  asRate?: boolean;
  /** Set when it is split: the split sheet opens instead. */
  split?: { year: number; month: number; columns: ColumnOption[] | null; parts: SplitPartView[] } | null;
};

/**
 * Assigning, shared by the inbox and the list: runs the action, hides the
 * row right away, and shows a toast with "Rückgängig". Also owns the detail
 * sheet of a booking. `onChanged` reloads lists the page itself doesn't.
 */
export function useAssign(onChanged?: () => unknown) {
  const sections = useSectionLabels();
  const router = useRouter();
  const toast = useToast();
  const { show } = toast;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<AssignTarget | null>(null);
  const [splitSheet, setSplitSheet] = useState<SplitSheetTarget | null>(null);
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
      opts: { month?: { year: number; month: number }; learn?: boolean } = {},
    ) => {
      hide(id, true);
      startBusy(async () => {
        const result = await assignTransaction({ transactionId: id, choice, ...opts });
        if (!result.ok) {
          hide(id, false);
          show({ text: ASSIGN_FAILED[result.reason] });
          return;
        }
        setSheet(null);
        const label = choiceLabel(choice, columns, sections);
        const more = result.alsoAssigned > 0 ? ` · ${result.alsoAssigned} weitere automatisch` : "";
        show({
          text: `${label}${more}`,
          action: { label: "Rückgängig", onAction: () => undo(id) },
        });
        router.refresh();
      });
    },
    [router, show, undo, sections],
  );

  const changed = () => {
    onChanged?.();
    router.refresh();
  };

  const sheetUi = (
    <>
      {sheet && (
        <BookingSheet
          key={sheet.id}
          head={sheet}
          open={!sheet.assigned}
          asRate={sheet.asRate}
          busy={busy}
          onClose={() => setSheet(null)}
          onPlace={(choice, { columns, ...opts }) => assign(sheet.id, choice, columns, opts)}
          onSplit={(month) => {
            setSheet(null);
            setSplitSheet({ ...sheet, ...month, split: null });
          }}
          onChanged={changed}
          onDone={(text) => {
            setSheet(null);
            show({ text });
            changed();
          }}
        />
      )}
      <SplitSheet
        target={splitSheet}
        busy={busy}
        onClose={() => setSplitSheet(null)}
        onSave={(parts) => {
          if (!splitSheet) return;
          const t = splitSheet;
          startBusy(async () => {
            const result = await splitTransaction({
              transactionId: t.id,
              month: { year: t.year, month: t.month },
              parts,
            });
            if (!result.ok) {
              show({ text: ASSIGN_FAILED[result.reason] ?? FAILED });
              return;
            }
            setSplitSheet(null);
            show({ text: `Aufgeteilt in ${parts.length} Kategorien` });
            changed();
          });
        }}
        onUndo={() => {
          if (!splitSheet) return;
          const id = splitSheet.id;
          startBusy(async () => {
            await unsplitTransaction(id);
            setSplitSheet(null);
            show({ text: "Aufteilung aufgehoben" });
            changed();
          });
        }}
      />
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );

  /** A split transaction opens straight into its parts; any other into its details. */
  const open = useCallback((target: AssignTarget) => {
    if (target.split) {
      const { parts, ...month } = target.split;
      setSplitSheet({ ...target, ...month, split: parts });
    } else setSheet(target);
  }, []);

  return { assign, hidden, openSheet: open, busy, ui: sheetUi };
}
