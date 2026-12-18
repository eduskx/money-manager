import type { Section } from "@prisma/client";
import type { EntryTracking } from "@/lib/entry-pill";
import type { EntryView } from "@/lib/month";
import { AddEntry } from "@/components/AddEntry";
import { EntryList } from "@/components/budget/EntryList";
import { ReserveAccountChip } from "@/components/budget/ReserveAccountChip";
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
}: {
  section: Section;
  entries: EntryView[];
  monthId: string;
  tracking?: EntryTracking;
  /** Rücklagen: the accounts a reserve can go to (chip under each row). */
  savingsAccounts?: SavingsAccountOption[] | null;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <EntryList
        entries={entries}
        section={section}
        tracking={tracking}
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
      <AddEntry monthId={monthId} section={section} />
    </div>
  );
}
