import type { EntryTracking } from "@/lib/entry-pill";
import type { EntryView } from "@/lib/month";
import { AddEntry } from "@/components/AddEntry";
import { EntryList } from "@/components/budget/EntryList";
import { TemplateAdd } from "@/components/budget/TemplateAdd";
import { ReserveAccountChip } from "@/components/budget/ReserveAccountChip";
import type { LabeledSection } from "@/lib/section-labels";
import type { SavingsAccountOption } from "@/lib/tagesgeld";

// Die Zeilen eines Abschnitts (Einnahmen oder Rücklagen) mit „Neuer Eintrag".
// Steht im Sheet der jeweiligen Kachel (`budget/SectionTile`); Ausgaben-Spalten
// haben ihr eigenes Sheet (`budget/ExpenseColumnTile`).
export function BudgetColumn({
  section,
  entries,
  monthId,
  tracking = null,
  savingsAccounts = null,
  split = false,
}: {
  section: LabeledSection;
  entries: EntryView[];
  monthId: string;
  tracking?: EntryTracking;
  /** Rücklagen: the accounts a reserve can go to (chip under each row). */
  savingsAccounts?: SavingsAccountOption[] | null;
  /** Bookings are listed above: show only what is still expected; "Neu" sits below the list. */
  split?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <EntryList
        entries={entries}
        tracking={tracking}
        split={split}
        extra={
          savingsAccounts
            ? (e) => (
                <ReserveAccountChip
                  entryId={e.id}
                  label={e.label}
                  accountId={e.savingsAccountId}
                  accounts={savingsAccounts}
                />
              )
            : undefined
        }
      />
      {!tracking ? (
        <TemplateAdd monthId={monthId} target={{ kind: "section", section }} />
      ) : (
        !split && <AddEntry monthId={monthId} section={section} />
      )}
    </div>
  );
}
