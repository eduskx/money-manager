import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { clearTemplate } from "@/lib/actions";
import {
  berlinYearMonth,
  totalsOfView,
  getOrCreateTemplate,
  loadMonthView,
} from "@/lib/month";
import { getSessionUser } from "@/lib/user";
import { getActiveHousehold } from "@/lib/household";
import { tidyBasis } from "@/lib/installment-plans";
import { loadAccountOptions } from "@/lib/tagesgeld";
import { ReadOnlyScope } from "@/components/household/ReadOnlyScope";
import { BudgetBoard } from "@/components/BudgetBoard";
import { CarryOverSwitch } from "@/components/CarryOverSwitch";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { TemplateInfoButton } from "@/components/budget/TemplateInfoButton";
import { sectionLabels } from "@/lib/section-labels";

// The standard plan (stored as the household's template month): same layout
// as a month. Every new month is filled from it (month-autofill.ts).
// Lives under Profil since S3 (simplify plan). Head = V2: explanation behind
// the ⓘ, the two functions as chips.
export default async function VorlagePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const household = await getActiveHousehold(session.user.id);
  const [user, template] = await Promise.all([
    getSessionUser(),
    getOrCreateTemplate({ householdId: household.id, userId: session.user.id }),
  ]);
  if (!user) redirect("/login");

  // Raten that ended or are missing here (time passes without a write).
  if (household.role !== "VIEWER") await tidyBasis(household.id);
  const view = await loadMonthView(template.id);
  const totals = totalsOfView(view);

  return (
    <div className="mx-auto w-full max-w-[1600px]">
        <SubPageHeader
          backHref="/dashboard"
          backLabel="Monat"
          title="Monatsgrundlage"
          subtitle="Damit startet jeder neue Monat"
          action={
            <TemplateInfoButton>
              <p>
                Jeder neue Monat füllt sich von selbst mit dem, was hier steht.
                Der nächste ist schon in den letzten sieben Tagen des Monats da.
                Monate, die es schon gibt, ändern sich nicht, wenn du hier etwas
                änderst.
              </p>
              {/* Says what the switch currently does, so the text never
                  claims a rule that is switched off. */}
              {household.carryOver ? (
                <p>
                  <strong className="text-ink">Rest in Folgemonat mitnehmen ist an:</strong>{" "}
                  Was am Monatsende übrig ist, nimmst du in den nächsten Monat mit.
                  Änderst du einen älteren Monat, rechnet die App alle danach neu.
                </p>
              ) : (
                <p>
                  <strong className="text-ink">Rest in Folgemonat mitnehmen ist aus:</strong>{" "}
                  Jeder Monat fängt bei null an. Schaltest du es wieder ein, ist
                  alles wie vorher.
                </p>
              )}
              <p>
                <strong className="text-ink">Monatsgrundlage leeren</strong> löscht alle
                Einträge und Kategorien der Monatsgrundlage. Bestehende Monate
                bleiben auch dabei unberührt.
              </p>
            </TemplateInfoButton>
          }
        />

        <ReadOnlyScope readOnly={household.role === "VIEWER"}>
        <div className="mt-4 flex flex-wrap items-center gap-2 px-1">
          <CarryOverSwitch enabled={household.carryOver} />
          <form action={clearTemplate}>
            <ConfirmSubmit
              confirm={{ title: "Monatsgrundlage wirklich leeren?", text: "Alle Einträge und Kategorien darin werden gelöscht. Deine Monate bleiben, wie sie sind.", action: "Leeren" }}
              className="inline-flex min-h-11 items-center rounded-full bg-red-600/10 px-4 text-callout font-semibold text-red-700 transition hover:bg-red-600/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:bg-red-400/15 dark:text-red-400 dark:hover:bg-red-400/20"
            >
              Monatsgrundlage leeren
            </ConfirmSubmit>
          </form>
        </div>

        {/* Gleicher Aufbau wie ein Monat */}
        <div className="mt-6">
          <BudgetBoard
            monthId={template.id}
            labels={sectionLabels(household)}
            installmentEmoji={household.installmentEmoji}
            view={view}
            totals={totals}
            running={berlinYearMonth(new Date())}
            savingsAccounts={await loadAccountOptions(household.id)}
          />
        </div>
        </ReadOnlyScope>
    </div>
  );
}
