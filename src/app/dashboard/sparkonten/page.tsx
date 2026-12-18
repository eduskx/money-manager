import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { loadAccountSummaries, MAX_SAVINGS_ACCOUNTS } from "@/lib/tagesgeld";
import { getActiveHousehold } from "@/lib/household";
import { formatEuro } from "@/lib/format";
import { loadBankBalances } from "@/lib/savings-bank";
import { AppHeader } from "@/components/shell/AppHeader";
import { NewAccountTile } from "@/components/savings/NewAccountTile";
import { SavingsTypeIcon } from "@/components/savings/SavingsTypeIcon";
import { cx, focusRing } from "@/components/ui";

// Sparen: every savings account as a tile (design lab pick B, without trend
// line or percentages: the entries are typed in by hand, so a depot only ever
// goes up and a chart would mislead). A tap opens the account.
export default async function SparkontenPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  const [summaries, bankBalances] = await Promise.all([
    loadAccountSummaries({ householdId: household.id, userId: session.user.id }),
    loadBankBalances(household.id),
  ]);
  // An account fed by the bank shows the bank's balance (role SAVINGS).
  const accounts = summaries.map((a) => {
    const bank = bankBalances.get(a.id);
    return bank === undefined ? a : { ...a, saldo: bank, subtitle: "laut Bank" };
  });
  const canAdd = accounts.length < MAX_SAVINGS_ACCOUNTS && household.role !== "VIEWER";
  const total = accounts.reduce((sum, a) => sum + a.saldo, 0);

  return (
    <div className="mx-auto w-full max-w-5xl">
      <AppHeader />

      <div className="mt-6 px-1">
        <h1 className="text-title">Sparen</h1>
        <p className="mt-1 text-callout text-muted tabular-nums">
          {formatEuro(total)} gespart · {accounts.length}{" "}
          {accounts.length === 1 ? "Konto" : "Konten"}
        </p>
      </div>

      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {accounts.map((a) => (
          <li key={a.id} className="min-w-0">
            <Link
              href={`/dashboard/sparkonten/${a.id}`}
              aria-label={`${a.name}: ${formatEuro(a.saldo)}, ${a.subtitle}`}
              className={cx(
                "flex h-full min-h-40 min-w-0 flex-col rounded-tile border border-line bg-surface p-4 text-ink shadow-sm",
                "transition duration-(--motion-fast) ease-standard hover:border-accent/60",
                "active:scale-[0.98] motion-reduce:active:scale-100",
                focusRing,
              )}
            >
              <SavingsTypeIcon type={a.type} />
              <span className="mt-3.5 line-clamp-2 text-[15px] font-bold leading-snug break-words">
                {a.name}
              </span>
              {/* Red only below zero: a statement about the number, not an accent. */}
              <span
                className={cx(
                  "mt-0.5 text-[17px] font-bold tabular-nums",
                  a.saldo < 0 && "text-red-600 dark:text-red-400",
                )}
              >
                {formatEuro(a.saldo)}
              </span>
              <span className="mt-0.5 text-[13px] text-muted tabular-nums">{a.subtitle}</span>
            </Link>
          </li>
        ))}
        {canAdd && (
          <li className="min-w-0">
            <NewAccountTile />
          </li>
        )}
      </ul>
    </div>
  );
}
