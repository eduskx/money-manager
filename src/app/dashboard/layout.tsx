import { redirect } from "next/navigation";

import { hasLiveBankConnection } from "@/lib/bank/context";
import { getActiveHousehold } from "@/lib/household";
import { hasRole } from "@/lib/household-roles";
import { resolvePalette } from "@/lib/palette";
import { sectionLabels } from "@/lib/section-labels";
import { getSessionUser } from "@/lib/user";
import { BankAutoRefresh } from "@/components/bank/BankAutoRefresh";
import { PaletteSync } from "@/components/PaletteSync";
import { MobileNav } from "@/components/shell/MobileNav";
import { SectionLabelsProvider } from "@/components/SectionLabelsProvider";
import { Sidebar } from "@/components/shell/Sidebar";
import { ConfirmDialog } from "@/components/ui";

// Fängt einen Fall ab, den es erst seit dem Gast-Modus gibt: eine gültige
// Session, deren Nutzer nicht mehr existiert.
//
// Wie das passiert: Ein Gast-Konto lebt GUEST_TTL_DAYS (7 Tage), das
// Session-Cookie aber 30. Wer nach acht Tagen mit gültigem Cookie zurückkommt,
// dessen Konto hat der Aufräumer längst gelöscht. Die Seiten würden dann
// versuchen, einen Monat für eine nicht mehr existierende userId anzulegen –
// und über den Fremdschlüssel mit einem 500er abstürzen.
//
// Der Check steht hier im Layout, weil er damit für JEDE Dashboard-Seite gilt.
// Im Root-Layout ginge es nicht: Das umschließt auch /login, und ein Redirect
// dorthin würde sich endlos im Kreis drehen.
//
// The same user row also carries the color world, which PaletteSync puts on
// <html> (the root layout stays session-free so /login can be static).
//
// The app shell (prototype C) lives here too: sidebar from lg, floating tab
// bar below. Each page renders its own header (AppHeader), because only the
// page knows its tools (month chip) and their data. The shell itself needs
// no data, so a tab switch only streams the page; loading.tsx files show
// skeletons meanwhile.
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Cached per request: the page asks for the same household anyway.
  const household = await getActiveHousehold(user.id);
  // Bank sync only runs for its owner, who must be allowed to edit.
  const autoRefresh = hasRole(household.role, "EDITOR") && (await hasLiveBankConnection(user, household.id));

  return (
    <>
      <PaletteSync palette={resolvePalette(user.palette)} />
      <a
        href="#inhalt"
        className="sr-only z-50 rounded-full bg-accent px-4 py-3 font-ui text-callout font-bold text-on-accent focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Zum Inhalt springen
      </a>
      <div className="app-canvas flex min-h-dvh flex-1 bg-canvas font-ui text-ink">
        <Sidebar />
        {/* pb-36: room below the content for the floating tab bar and the
            home indicator, so the last card can scroll free of it. */}
        <main
          id="inhalt"
          className="min-w-0 flex-1 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(9rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-10 lg:pt-8 lg:pb-12"
        >
          <SectionLabelsProvider labels={sectionLabels(household)}>{children}</SectionLabelsProvider>
        </main>
      </div>
      <MobileNav />
      <ConfirmDialog />
      {autoRefresh && <BankAutoRefresh />}
    </>
  );
}
