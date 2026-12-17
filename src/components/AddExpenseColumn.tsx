import { addExpenseColumn } from "@/lib/actions";
import { IconPlus } from "@/components/icons";

// Dashed tile at the end of the column grid: creates a column named
// "Neue Spalte" right away (rule: create first, name via the pencil after).
// BudgetBoard stops rendering it at MAX_EXPENSE_COLUMNS.
export function AddExpenseColumn({ monthId }: { monthId: string }) {
  return (
    <form action={addExpenseColumn} className="flex min-w-0">
      <input type="hidden" name="monthId" value={monthId} />
      <input type="hidden" name="name" value="Neue Kategorie" />
      <button
        type="submit"
        className="flex min-h-40 w-full flex-col items-center justify-center gap-2 rounded-tile border-[1.5px] border-dashed border-ink text-sm font-semibold text-ink transition hover:border-accent hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <IconPlus className="h-5 w-5" />
        Neue Kategorie
      </button>
    </form>
  );
}
