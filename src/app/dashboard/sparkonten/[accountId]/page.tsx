import { notFound, redirect } from "next/navigation";
import { TagesgeldKind } from "@prisma/client";

import { auth } from "@/auth";
import {
  computeTagesgeldTotals,
  countSavingsAccounts,
  getOrCreateTagesgeldBlocks,
  getSavingsAccount,
} from "@/lib/tagesgeld";
import { SAVINGS_TYPE_INFO, formatEuroShort } from "@/lib/savings-types";
import { getActiveHousehold } from "@/lib/household";
import { deleteSavingsAccount, renameSavingsAccount } from "@/lib/actions";
import { formatEuro } from "@/lib/format";
import { loadBankSavings } from "@/lib/savings-bank";
import { loadMovements, loadPendingReserves, loadPlannedPerMonth } from "@/lib/savings-deposits";
import { dayInBerlin, groupMovements } from "@/lib/savings-movements";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableName } from "@/components/EditableName";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { MovementButtons, MovementEditor, MovementGroups } from "@/components/savings/MovementList";
import { ReserveCard } from "@/components/savings/ReserveCard";
import { SavingsBlockTile } from "@/components/savings/SavingsBlockTile";
import { SavingsTargetField } from "@/components/savings/SavingsTargetField";
import { SavingsTypeSwitch } from "@/components/savings/SavingsTypeSwitch";
import { IconTrash } from "@/components/icons";
import { ProgressBar } from "@/components/ui";
import { bigNumber } from "@/components/styles";

// One savings account (simplify S4, Edu's pick A): balance with
// "Einzahlen" / "Abheben", reserves from the Budget that wait for a tap, then
// every movement in one list by month. Own blocks of old accounts (ETF …)
// stay below as "Weitere Werte"; new ones are not offered any more. Then the
// account's settings (name, type, delete).
export default async function SparkontoPage({ params }: { params: Promise<{ accountId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { accountId } = await params;
  const household = await getActiveHousehold(session.user.id);
  const account = await getSavingsAccount(household.id, accountId);
  if (!account) notFound();

  const [blocks, accountCount, movements, reserves, planned, bank] = await Promise.all([
    getOrCreateTagesgeldBlocks(account.id),
    countSavingsAccounts(household.id),
    loadMovements(account.id),
    loadPendingReserves(account.id),
    loadPlannedPerMonth(account.id),
    loadBankSavings(household.id, account.id),
  ]);
  const totals = computeTagesgeldTotals(blocks);
  const info = SAVINGS_TYPE_INFO[account.type];
  const readOnly = household.role === "VIEWER";

  const customBlocks = blocks.filter((b) => b.kind === TagesgeldKind.CUSTOM);
  // Fed by a bank account (role SAVINGS): the bank's balance and bookings,
  // nothing to type in. Earlier hand-typed entries stay in the DB, unshown.
  const groups = groupMovements(bank ? bank.movements : movements);
  const saldo = bank ? (bank.balance ?? totals.saldo) : totals.saldo;
  const today = dayInBerlin(new Date());

  const target = account.type === "GOAL" ? account.targetAmount : null;
  const missing = target !== null ? Math.max(0, target - saldo) : 0;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <SubPageHeader
        backHref="/dashboard/sparkonten"
        backLabel="Sparen"
        title={account.name}
        // The type under the title, unless the name already says it.
        subtitle={account.name === info.label ? undefined : info.label}
      />

      <ReadOnlyScope readOnly={readOnly}>
        <MovementEditor accountId={account.id} today={today}>
          {/* Balance */}
          <section aria-labelledby="balance-heading" className="mt-5 rounded-card bg-surface p-5 shadow-sm">
            <h2 id="balance-heading" className="text-[13px] text-muted">
              {bank ? "Kontostand laut Bank" : account.type === "DEPOT" ? "Eingezahlt" : "Kontostand"}
            </h2>
            <p className={`mt-0.5 ${bigNumber} ${saldo < 0 ? "text-red-600 dark:text-red-400" : ""}`}>
              {formatEuro(saldo)}
            </p>
            {bank && (
              <p className="mt-1 text-[13px] text-muted">
                {bank.source}
                {bank.balanceAt ? ` · aktualisiert ${formatUpdated(bank.balanceAt)}` : " · Kontostand kommt mit dem nächsten Abruf"}
              </p>
            )}
            {account.type === "DEPOT" && !bank && (
              <p className="mt-1 text-[13px] text-faint">Was du eingezahlt hast, ohne Kursgewinne oder -verluste.</p>
            )}

            {account.type === "GOAL" && (
              <div className="mt-4">
                {target !== null ? (
                  <>
                    <ProgressBar
                      value={Math.min(saldo, target)}
                      max={target}
                      label="Fortschritt zum Ziel"
                      valueText={`${formatEuro(saldo)} von ${formatEuro(target)}`}
                    />
                    <p className="mt-2 flex justify-between gap-3 text-[13px] tabular-nums">
                      <span className="text-muted">Ziel {formatEuroShort(target)}</span>
                      <span className={missing === 0 ? "font-semibold text-positive" : "text-muted"}>
                        {missing === 0 ? "Ziel erreicht" : `noch ${formatEuroShort(missing)}`}
                      </span>
                    </p>
                  </>
                ) : (
                  <p className="text-[13px] text-muted">Leg ein Ziel fest, dann siehst du, wie viel noch fehlt.</p>
                )}
                <div className="mt-3">
                  <SavingsTargetField key={target ?? "none"} accountId={account.id} target={target} />
                </div>
              </div>
            )}

            {!bank && <MovementButtons inLabel={info.inAction} outLabel={info.outAction} />}
          </section>

          {!bank &&
            reserves.map((r) => (
              <ReserveCard key={r.entryId} reserve={r} />
            ))}
          {!bank && planned > 0 && reserves.length === 0 && (
            <p className="mx-1 mt-3 text-callout text-muted tabular-nums">
              Aus dem Budget kommen {formatEuro(planned)} im Monat.
            </p>
          )}

          <MovementGroups
            groups={groups}
            emptyText={bank ? "Noch keine Buchungen von der Bank." : undefined}
          />

          {customBlocks.length > 0 && (
            <section aria-labelledby="custom-heading" className="mt-8">
              <h2 id="custom-heading" className="px-1 text-section font-bold">
                Weitere Werte
              </h2>
              <p className="mx-1 mt-0.5 text-caption text-muted">Zählen nicht in den Kontostand.</p>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {customBlocks.map((b) => (
                  <SavingsBlockTile key={b.id} blockId={b.id} title={b.name} entries={b.entries} custom />
                ))}
              </div>
            </section>
          )}
        </MovementEditor>

        {/* Settings */}
        {!readOnly && (
          <section aria-labelledby="settings-heading" className="mt-8">
            <h2 id="settings-heading" className="px-1 text-section font-bold">
              Konto
            </h2>
            <div className="mt-3 space-y-5 rounded-card bg-surface p-4 shadow-sm">
              <div>
                <p className="mx-1 text-caption font-semibold text-muted">Name</p>
                <div className="-mx-1 mt-0.5 flex min-w-0">
                  <EditableName
                    id={account.id}
                    name={account.name}
                    action={renameSavingsAccount}
                    ariaLabel="Name des Kontos"
                    className="text-body font-bold text-ink"
                    iconClassName="text-faint"
                  />
                </div>
              </div>

              <SavingsTypeSwitch accountId={account.id} type={account.type} />

              {accountCount > 1 && (
                <form action={deleteSavingsAccount} className="border-t border-line pt-3">
                  <input type="hidden" name="id" value={account.id} />
                  <ConfirmSubmit
                    message={`Konto „${account.name}“ wirklich löschen? Alle Einträge dieses Kontos gehen unwiderruflich verloren.`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-field px-2 text-sm font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <IconTrash className="h-4 w-4" />
                    Konto löschen
                  </ConfirmSubmit>
                </form>
              )}
            </div>
          </section>
        )}
      </ReadOnlyScope>
    </div>
  );
}

/** "18.12., 09:30" in Berlin time. */
function formatUpdated(at: Date): string {
  return new Intl.DateTimeFormat("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Berlin",
  }).format(at);
}
