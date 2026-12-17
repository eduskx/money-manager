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
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { AddCustomBlock } from "@/components/AddCustomBlock";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EditableName } from "@/components/EditableName";
import { YearSwitcher } from "@/components/YearSwitcher";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { SavingsBlockTile } from "@/components/savings/SavingsBlockTile";
import { SavingsTargetField } from "@/components/savings/SavingsTargetField";
import { SavingsTypeSwitch } from "@/components/savings/SavingsTypeSwitch";
import { IconTrash } from "@/components/icons";
import { ProgressBar } from "@/components/ui";
import { bigNumber } from "@/components/styles";

// One savings account: balance on top, then its blocks as tiles that open a
// sheet with the entries (like the expense columns in Budget), then the
// account's settings (name, type, delete).
export default async function SparkontoPage({
  params,
  searchParams,
}: {
  params: Promise<{ accountId: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const { accountId } = await params;
  const household = await getActiveHousehold(session.user.id);
  const account = await getSavingsAccount(household.id, accountId);
  if (!account) notFound();

  // Jahr aus der URL; weiter als das echte aktuelle Jahr geht es nicht.
  const maxYear = new Date().getFullYear();
  const sp = await searchParams;
  let year = Number(sp.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    year = maxYear;
  }
  if (year > maxYear) {
    redirect(`/dashboard/sparkonten/${accountId}?year=${maxYear}`);
  }

  const [blocks, accountCount] = await Promise.all([
    getOrCreateTagesgeldBlocks(account.id),
    countSavingsAccounts(household.id),
  ]);
  const totals = computeTagesgeldTotals(blocks);
  const info = SAVINGS_TYPE_INFO[account.type];
  const readOnly = household.role === "VIEWER";

  const einnahmen = blocks.find((b) => b.kind === TagesgeldKind.EINNAHMEN);
  const ausgaben = blocks.find((b) => b.kind === TagesgeldKind.AUSGABEN);
  const zurueck = blocks.find((b) => b.kind === TagesgeldKind.ZURUECKGELEGT);
  const customBlocks = blocks.filter((b) => b.kind === TagesgeldKind.CUSTOM);

  // Einnahmen und Ausgaben werden pro Jahr geführt – der Kontostand zählt aber
  // alle Jahre zusammen.
  const ofYear = <T extends { year: number | null }>(entries: T[]) => entries.filter((e) => e.year === year);

  const target = account.type === "GOAL" ? account.targetAmount : null;
  const missing = target !== null ? Math.max(0, target - totals.saldo) : 0;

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
        {/* Balance */}
        <section aria-labelledby="balance-heading" className="mt-5 rounded-card bg-surface p-5 shadow-sm">
          <h2 id="balance-heading" className="text-[13px] text-muted">
            {account.type === "DEPOT" ? "Eingezahlt" : "Kontostand"}
          </h2>
          <p className={`mt-0.5 ${bigNumber} ${totals.saldo < 0 ? "text-red-600 dark:text-red-400" : ""}`}>
            {formatEuro(totals.saldo)}
          </p>
          {account.type === "DEPOT" && (
            <p className="mt-1 text-[13px] text-faint">Was du eingezahlt hast, ohne Kursgewinne oder -verluste.</p>
          )}

          {account.type === "GOAL" && (
            <div className="mt-4">
              {target !== null ? (
                <>
                  <ProgressBar
                    value={Math.min(totals.saldo, target)}
                    max={target}
                    label="Fortschritt zum Ziel"
                    valueText={`${formatEuro(totals.saldo)} von ${formatEuro(target)}`}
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

          {totals.zurueckgelegt !== 0 && (
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-[13px] tabular-nums">
              <div>
                <dt className="text-muted">davon zurückgelegt</dt>
                <dd className="font-semibold">{formatEuro(totals.zurueckgelegt)}</dd>
              </div>
              <div>
                <dt className="text-muted">ohne Rücklagen</dt>
                <dd className="font-semibold">{formatEuro(totals.saldoExklZurueck)}</dd>
              </div>
            </dl>
          )}
        </section>

        {/* Blocks */}
        <section aria-labelledby="blocks-heading" className="mt-6">
          <div className="flex items-center justify-between gap-3 px-1">
            <h2 id="blocks-heading" className="text-section font-bold">
              Einträge
            </h2>
            <YearSwitcher accountId={account.id} year={year} maxYear={maxYear} />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {einnahmen && (
              <SavingsBlockTile
                blockId={einnahmen.id}
                title={info.inLabel}
                entries={ofYear(einnahmen.entries)}
                year={year}
              />
            )}
            {ausgaben && (
              <SavingsBlockTile
                blockId={ausgaben.id}
                title={info.outLabel}
                entries={ofYear(ausgaben.entries)}
                year={year}
              />
            )}
            {zurueck && <SavingsBlockTile blockId={zurueck.id} title="Rücklagen" entries={zurueck.entries} />}
            {customBlocks.map((b) => (
              <SavingsBlockTile key={b.id} blockId={b.id} title={b.name} entries={b.entries} custom />
            ))}
            {!readOnly && <AddCustomBlock accountId={account.id} />}
          </div>
        </section>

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
