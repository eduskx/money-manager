import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { loadAccountSummaries, MAX_SAVINGS_ACCOUNTS } from "@/lib/tagesgeld";
import { getActiveHousehold } from "@/lib/household";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import {
  addSavingsAccount,
  deleteSavingsAccount,
  renameSavingsAccount,
} from "@/lib/actions";
import { formatEuro } from "@/lib/format";
import { EditableName } from "@/components/EditableName";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { AppHeader } from "@/components/shell/AppHeader";
import { buttonClasses } from "@/components/ui";
import {
  bigNumber,
  filledHeader,
  filledHeaderTitle,
  tileFlush,
} from "@/components/styles";
import {
  IconChevronRight,
  IconPlus,
  IconTrash,
} from "@/components/icons";

// Übersicht aller Sparkonten: je Konto Name (über den Stift bearbeitbar) und
// Saldo. Ein Klick auf den Saldo-Bereich öffnet das Konto.
export default async function SparkontenPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  const accounts = await loadAccountSummaries({
    householdId: household.id,
    userId: session.user.id,
  });
  const canAdd = accounts.length < MAX_SAVINGS_ACCOUNTS;
  const canDelete = accounts.length > 1;

  const total = accounts.reduce((sum, a) => sum + a.saldo, 0);

  return (
    <div className="mx-auto w-full max-w-5xl">
        <AppHeader />

        <div className="mt-6 flex flex-wrap items-end justify-between gap-3 px-1">
          <div>
            <h1 className="text-title">Sparen</h1>
            <p className="mt-1 text-callout text-muted tabular-nums">
              {formatEuro(total)} gespart · {accounts.length} {accounts.length === 1 ? "Konto" : "Konten"}
            </p>
          </div>
          {canAdd && household.role !== "VIEWER" && (
            <form action={addSavingsAccount}>
              <button type="submit" className={buttonClasses({ variant: "outline", size: "sm" })}>
                <IconPlus className="h-4 w-4" />
                Konto hinzufügen
              </button>
            </form>
          )}
        </div>

        <ReadOnlyScope readOnly={household.role === "VIEWER"}>

        {/* Konten */}
        <section className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((a) => (
            // min-h-64: rund 50 % höher als der Inhalt braucht. Die Luft geht
            // an den Saldo-Bereich (flex-1 + items-end), der Betrag sitzt also
            // unten – Name oben, Zahl unten.
            <article key={a.id} className={`${tileFlush} min-h-64`}>
              <header className={filledHeader}>
                <EditableName
                  id={a.id}
                  name={a.name}
                  action={renameSavingsAccount}
                  ariaLabel="Name des Sparkontos"
                  className={filledHeaderTitle}
                  iconClassName="text-faint"
                />
                {canDelete && (
                  <form action={deleteSavingsAccount} className="shrink-0">
                    <input type="hidden" name="id" value={a.id} />
                    <ConfirmSubmit
                      message={`Sparkonto „${a.name}“ wirklich löschen? Alle Blöcke und Einträge dieses Kontos gehen unwiderruflich verloren.`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-faint transition hover:bg-red-500/20 hover:text-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40"
                    >
                      <IconTrash className="h-4 w-4" />
                    </ConfirmSubmit>
                  </form>
                )}
              </header>

              {/* Der Saldo-Bereich ist der Link ins Konto. Er ist bewusst vom
                  Namensfeld getrennt – sonst würde jeder Umbenenn-Versuch
                  navigieren. */}
              <Link
                href={`/dashboard/sparkonten/${a.id}`}
                className="flex flex-1 items-end justify-between gap-2 p-4 transition hover:bg-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 sm:p-5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted">Saldo</p>
                  {/* Rot nur bei Minus – das ist keine Akzentfarbe, sondern
                      eine Aussage über die Zahl. */}
                  <p
                    className={`mt-1 ${bigNumber} ${
                      a.saldo >= 0 ? "text-ink" : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {formatEuro(a.saldo)}
                  </p>
                </div>
                <span aria-hidden className="shrink-0 text-faint">
                  <IconChevronRight className="h-5 w-5" />
                </span>
              </Link>
            </article>
          ))}
        </section>
        </ReadOnlyScope>
    </div>
  );
}
