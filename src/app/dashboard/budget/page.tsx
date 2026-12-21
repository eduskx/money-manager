import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getActiveHousehold } from "@/lib/household";
import { deleteAllMonths, deleteCurrentMonth } from "@/lib/actions";
import {
  totalsOfView,
  getMonth,
  isMonthAfter,
  loadMonthChain,
  loadMonthView,
  maxSelectableMonth,
  monthKey,
  previousMonth,
} from "@/lib/month";
import { hasTransactions, loadMonthActuals } from "@/lib/transactions";
import { berlinToday } from "@/lib/entry-pill";
import { BudgetBoard } from "@/components/BudgetBoard";
import { loadBalanceBasis } from "@/lib/balance-left-db";
import { prisma } from "@/lib/prisma";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { EmptyMonthTile } from "@/components/EmptyMonthTile";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { AppHeader } from "@/components/shell/AppHeader";
import { MonthChip } from "@/components/shell/MonthChip";
import { monthQuery, parseMonthParams } from "@/lib/month-params";
import { loadAccountOptions } from "@/lib/tagesgeld";

const monthLong = new Intl.DateTimeFormat("de-DE", { month: "long" });
const monthYear = new Intl.DateTimeFormat("de-DE", {
  month: "long",
  year: "numeric",
});

// Der Budget-Tab: der Monat zum Bearbeiten (Einnahmen, Ausgaben-Spalten,
// Saldo). Der Monat kommt aus dem Monats-Chip im Kopf (?y=&m=), neue Monate
// übernehmen den Plan des Vormonats (Standardplan liegt im Profil).
// searchParams ist in Next 16 asynchron.
export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<{ y?: string; m?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  // Jahr/Monat aus der URL, sonst der aktuelle Monat.
  const now = new Date();
  const { year, month } = parseMonthParams(await searchParams, now);

  // Limit: the current year (in December also the next one), see
  // maxSelectableMonth. Months beyond it redirect to the limit.
  const maxMonthValue = maxSelectableMonth();
  if (isMonthAfter(year, month, maxMonthValue)) {
    redirect(`/dashboard/budget${monthQuery(maxMonthValue)}`);
  }

  // Der Haushalt, den der Nutzer gerade sieht: Ihm gehören die Monate, und er
  // liefert `carryOver` für die Kette unten. Die Mitgliedschaft ist damit
  // geprüft – alles Weitere filtert über household.id.
  const household = await getActiveHousehold(session.user.id);
  const carryOver = household.carryOver;

  // Monat und Kette holen.
  //
  // `budgetMonth` kann null sein: Ein Monat existiert erst, wenn der Nutzer
  // ihn über „Plan übernehmen" angelegt hat. Bloßes Durchblättern legt nichts
  // mehr an.
  //
  // Die Kette hängt nur am Haushalt, nicht am Monat – sie läuft deshalb schon
  // hier mit, statt auf den Monat zu warten.
  const [budgetMonth, chain] = await Promise.all([
    getMonth(household.id, year, month),
    loadMonthChain(household.id, carryOver),
  ]);

  //   view  = die Ansicht dieses einen Monats (Spalten + Zeilen); entfällt,
  //           wenn der Monat noch gar nicht existiert
  //   chain = alle Monate durchgerechnet -> liefert den „Vormonat"-Übertrag
  //           sowie income/restbetrag inkl. Übertrag. Wird auch für den
  //           leeren Zustand gebraucht: Ihre Schlüssel sagen dem
  //           Monats-Chip, welche Monate schon erzeugt sind.
  // Der laufende Monat mit Bankdaten rechnet „Übrig" vom Kontostand (wie Start).
  const running =
    berlinToday(now).slice(0, 7) ===
    `${year}-${String(month).padStart(2, "0")}`;
  const [view, actuals, active, savingsAccounts, basis] = await Promise.all([
    budgetMonth ? loadMonthView(budgetMonth.id) : null,
    budgetMonth ? loadMonthActuals(budgetMonth.id) : null,
    hasTransactions(household.id),
    loadAccountOptions(household.id),
    budgetMonth && running
      ? loadBalanceBasis(prisma, household.id, budgetMonth.id, { year, month })
      : null,
  ]);

  const comp =
    chain.get(monthKey(year, month)) ??
    // Fallback (sollte für einen existierenden Monat nicht vorkommen).
    (view
      ? {
          ...totalsOfView(view),
          carry: 0,
          hasPrev: false,
          carryFrom: null,
          carryIsActual: false,
          carryIsOpening: false,
          beforeStart: false,
          carryComputed: null,
        }
      : null);

  // Welche Monate gibt es schon? Format „2026-7" – dasselbe wie monthKey().
  const generatedKeys = Array.from(chain.keys());

  // "Geht in den ‹Monat›" (Edu's pick B, 2026-12-21): the next existing month
  // whose carry comes from this one; the value set by hand is stored there.
  const nextKey = budgetMonth
    ? [...chain.entries()].find(
        ([, c]) => c.carryFrom?.year === year && c.carryFrom?.month === month,
      )
    : undefined;
  const nextMonth = nextKey
    ? await prisma.month.findFirst({
        where: {
          householdId: household.id,
          isTemplate: false,
          year: Number(nextKey[0].split("-")[0]),
          month: Number(nextKey[0].split("-")[1]),
        },
        select: { id: true, year: true, month: true },
      })
    : null;
  const carryOut =
    nextKey && nextMonth
      ? {
          nextMonthId: nextMonth.id,
          nextName: (nextMonth.year === year ? monthLong : monthYear).format(
            new Date(nextMonth.year as number, (nextMonth.month as number) - 1),
          ),
          amount: nextKey[1].carry,
          computed: nextKey[1].carryComputed,
        }
      : null;

  // Beschriftung der Übertrags-Zeile. Kommt der Übertrag aus dem direkten
  // Kalender-Vormonat, heißt sie wie gewohnt „Vormonat". Kommt er über eine
  // Lücke (Monate dazwischen gelöscht oder nie erzeugt), steht die Quelle
  // dran – sonst hieße die Zeile „Vormonat" und zeigte eine Zahl aus einem
  // ganz anderen Monat.
  const prevOf = previousMonth(year, month);
  const carryLabel =
    comp?.carryFrom &&
    !(
      comp.carryFrom.year === prevOf.year &&
      comp.carryFrom.month === prevOf.month
    )
      ? `Übertrag aus ${monthYear.format(
          new Date(comp.carryFrom.year, comp.carryFrom.month - 1),
        )}`
      : undefined; // undefined -> Standard „Vormonat"

  return (
    <div className="mx-auto w-full max-w-[1600px]">
      <AppHeader
        tool={
          <MonthChip
            year={year}
            today={{ year: now.getFullYear(), month: now.getMonth() + 1 }}
            month={month}
            maxYear={maxMonthValue.year}
            maxMonth={maxMonthValue.month}
            generatedKeys={generatedKeys}
          />
        }
      />

      <div className="mt-6 px-1">
        <h1 className="text-title">Budget</h1>
        <p className="mt-1 text-callout text-muted">
          {monthYear.format(new Date(year, month - 1))}
        </p>
      </div>

      <ReadOnlyScope readOnly={household.role === "VIEWER"}>
        {/* Entweder das Budget – oder, wenn der Monat noch nicht erzeugt
            wurde, die gestrichelte Import-Kachel. */}
        {comp?.beforeStart && (
          <p className="mt-5 rounded-card bg-sunken px-4 py-3 text-callout">
            <b>Vor deinem Start.</b>{" "}
            {monthYear.format(new Date(year, month - 1)).split(" ")[0]} zählt
            nicht mehr mit, nichts davon geht in die Monate danach. Du kannst
            ihn ansehen oder löschen. Den Startpunkt änderst du unter Profil ›
            Budget.
          </p>
        )}
        <div className={comp?.beforeStart ? "mt-6 opacity-75" : "mt-6"}>
          {budgetMonth && view && comp ? (
            <BudgetBoard
              monthId={budgetMonth.id}
              view={view}
              totals={comp}
              carry={comp.hasPrev ? comp.carry : null}
              carryLabel={
                comp.carryIsOpening
                  ? "Startguthaben"
                  : comp.carryComputed !== null
                    ? `${carryLabel ?? "Vormonat"} (von Hand)`
                    : comp.carryIsActual
                    ? `${carryLabel ?? "Vormonat"} (Ist)`
                    : carryLabel
              }
              actuals={actuals ?? undefined}
              tracking={{
                month: { year, month },
                today: berlinToday(now),
                active,
              }}
              savingsAccounts={savingsAccounts}
              basis={active ? basis : null}
              carryOut={carryOut}
            />
          ) : (
            <EmptyMonthTile
              householdId={household.id}
              year={year}
              month={month}
            />
          )}
        </div>
      </ReadOnlyScope>

      <ReadOnlyScope readOnly={household.role === "VIEWER"}>
        {/* Löschoptionen – bewusst dezent und vom Rest abgesetzt. Nur zu
            sehen, wenn es etwas zu löschen gibt: Auf einem leeren Monat wäre
            „Diesen Monat löschen" ein Knopf ohne Wirkung. */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs">
          {budgetMonth && (
            <form action={deleteCurrentMonth}>
              <input type="hidden" name="year" value={year} />
              <input type="hidden" name="month" value={month} />
              <ConfirmSubmit
                message={`„${monthYear.format(new Date(year, month - 1))}“ wirklich löschen? Alle Einträge dieses Monats gehen verloren. Du bleibst auf dem Monat und kannst den Plan neu übernehmen.`}
                className="rounded-md px-2 py-1.5 font-medium text-muted transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
              >
                Diesen Monat löschen
              </ConfirmSubmit>
            </form>
          )}

          {generatedKeys.length > 0 && (
            <form action={deleteAllMonths}>
              <ConfirmSubmit
                message={`Wirklich ALLE Monate löschen? Alle eingetragenen Monatsdaten gehen verloren, der Standardplan bleibt. Jeder Monat ist danach wieder leer; du landest beim aktuellen Monat (${monthYear.format(now)}).`}
                className="rounded-md px-2 py-1.5 font-medium text-muted transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:hover:bg-red-950/40 dark:hover:text-red-400"
              >
                Alle Monate löschen
              </ConfirmSubmit>
            </form>
          )}
        </div>
      </ReadOnlyScope>
    </div>
  );
}
