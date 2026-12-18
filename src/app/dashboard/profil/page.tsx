import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { GUEST_TTL_DAYS } from "@/lib/guest";
import { getSessionUser } from "@/lib/user";
import { ProfileSettings } from "@/components/ProfileSettings";
import { resolvePalette } from "@/lib/palette";
import { PaletteToggle } from "@/components/PaletteToggle";
import { PatternPicker } from "@/components/PatternPicker";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FreeAmountPeriodToggle } from "@/components/FreeAmountPeriodToggle";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { Card, LinkRow, LinkRows } from "@/components/ui";
import { loadBankStatus } from "@/lib/bank/actions";
import { BankSettings } from "@/components/bank/BankSettings";
import { ConsentHint } from "@/components/bank/ConsentHint";
import { loadConsentAttention } from "@/lib/bank/attention";
import { pushConfig } from "@/lib/push/config";
import { prisma } from "@/lib/prisma";
import { getActiveHousehold } from "@/lib/household";
import { loadStartSettings } from "@/lib/budget-start-db";
import { BudgetStartRow } from "@/components/budget/BudgetStartRow";

export default async function ProfilPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  // Kostet keine eigene Abfrage – siehe getSessionUser.
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const [bank, attention, startSettings] = await Promise.all([
    loadBankStatus(),
    loadConsentAttention(),
    loadStartSettings(prisma, household.id),
  ]);

  // Ablaufdatum eines Gast-Kontos. Bewusst hier formatiert und als Text
  // weitergegeben: Der Server kennt die Zeitzone, der Client würde beim
  // Hydrieren sonst ein anderes Datum rendern als der Server.
  const guestExpiresAt = user.isGuest
    ? new Intl.DateTimeFormat("de-DE", { dateStyle: "long" }).format(
        new Date(user.createdAt.getTime() + GUEST_TTL_DAYS * 24 * 60 * 60 * 1000),
      )
    : null;

  return (
    <div className="mx-auto w-full max-w-2xl">
      <SubPageHeader backHref="/dashboard" backLabel="Start" title="Profil" subtitle="Konto und Einstellungen" />

      <ConsentHint items={attention} />

      {/* Theme and color world moved here from the old header: the new
          header stays as calm as the prototype. */}
      <Card padding="lg" className="mt-6">
        <h2 className="text-section">Darstellung</h2>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-body">Hell oder dunkel</span>
          <ThemeToggle />
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-body">Farbwelt</span>
          <PaletteToggle palette={resolvePalette(user.palette)} />
        </div>
        <div className="mt-2">
          <PatternPicker />
        </div>
        <div className="mt-2">
          <PatternPicker target="card" />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-body">Frei verfügbar anzeigen</span>
          <FreeAmountPeriodToggle period={user.freeAmountPeriod} />
        </div>
      </Card>

      {/* The standard plan moved here from Budget (simplify S3): new months
          copy the previous month, so it is a setting, not a daily screen. */}
      <h2 className="mx-1 mt-6 mb-2 text-section">Budget</h2>
      <LinkRows>
        <LinkRow href="/dashboard/vorlage">
          Standardplan
          <span className="block truncate text-caption text-muted">Für den ersten Monat und Neustarts</span>
        </LinkRow>
        <BudgetStartRow
          start={startSettings.start}
          options={startSettings.options}
          readOnly={household.role === "VIEWER"}
        />
      </LinkRows>

      {bank.enabled && (
        <BankSettings
          connections={bank.connections}
          hasCredential={bank.hasCredential}
          pushKey={pushConfig()?.publicKey ?? null}
        />
      )}

      <div className="mt-4">
        <ProfileSettings
          name={user.name ?? ""}
          email={user.email}
          isGuest={user.isGuest}
          guestExpiresAt={guestExpiresAt}
        />
      </div>
    </div>
  );
}
