import { confirmBudgetDeposit } from "@/lib/savings-actions";
import { formatEuro } from "@/lib/format";
import type { Reserve } from "@/lib/savings-movements";
import { SubmitButton } from "@/components/SubmitButton";
import { buttonClasses } from "@/components/ui";

const MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];

/**
 * A reserve from the Budget that waits to be paid in (Edu's pick A): one tap
 * on "Eingezahlt" books it on the account. With bank data the app books it
 * by itself once the transfer is assigned to the reserve.
 */
export function ReserveCard({ reserve }: { reserve: Reserve }) {
  return (
    <form
      action={confirmBudgetDeposit}
      className="mt-3 flex min-w-0 items-center gap-3 rounded-card bg-accent/10 px-4 py-3.5"
    >
      <input type="hidden" name="entryId" value={reserve.entryId} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">
          {reserve.label} · <span className="tabular-nums">{formatEuro(reserve.amount)}</span>
        </p>
        <p className="text-caption text-muted">Im Budget für {MONTHS[reserve.month - 1]} geplant</p>
      </div>
      <SubmitButton className={buttonClasses({ size: "sm", className: "shrink-0" })}>Eingezahlt</SubmitButton>
    </form>
  );
}
