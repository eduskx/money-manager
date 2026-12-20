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
import { SettingsTabs } from "@/components/SettingsTabs";
import { parseSettingsTab, visibleSettingsTabs } from "@/lib/settings-tabs";
import { loadBankStatus } from "@/lib/bank/actions";
import { BankSettings } from "@/components/bank/BankSettings";
import { ConsentHint } from "@/components/bank/ConsentHint";
import { loadConsentAttention } from "@/lib/bank/attention";
import { pushConfig } from "@/lib/push/config";
import { prisma } from "@/lib/prisma";
import { getActiveHousehold } from "@/lib/household";
import { loadStartSettings } from "@/lib/budget-start-db";
import { BudgetStartRow } from "@/components/budget/BudgetStartRow";

export default async function ProfilPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  // Kostet keine eigene Abfrage – siehe getSessionUser.
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const household = await getActiveHousehold(session.user.id);
  const [bank, attention, params] = await Promise.all([
    loadBankStatus(),
    loadConsentAttention(),
    searchParams,
  ]);
  const tab = parseSettingsTab(params.tab, bank.enabled);
  // Only the Budget tab needs the start point (it sums bookings per month).
  const startSettings = tab === "budget" ? await loadStartSettings(prisma, household.id) : null;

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
      <SubPageHeader backHref="/dashboard" backLabel="Start" title="Einstellungen" />

      {/* The consent hint stays above the tabs: it is the one thing the
          avatar badge points to, whichever tab is open. */}
      <ConsentHint items={attention} />

      <SettingsTabs tabs={visibleSettingsTabs(bank.enabled)} current={tab} />

      {tab === "darstellung" && (
        <Card padding="lg" className="mt-4">
          <h2 className="sr-only">Darstellung</h2>
          <div className="flex items-center justify-between gap-3">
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
      )}

      {/* The standard plan sits here (simplify S3): new months copy the
          previous month, so it is a setting, not a daily screen. */}
      {tab === "budget" && startSettings && (
        <>
          <h2 className="sr-only">Budget</h2>
          <LinkRows className="mt-4">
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
        </>
      )}

      {tab === "bank" && bank.enabled && (
        <BankSettings
          connections={bank.connections}
          hasCredential={bank.hasCredential}
          pushKey={pushConfig()?.publicKey ?? null}
        />
      )}

      {tab === "konto" && (
        <div className="mt-4">
          <ProfileSettings
            name={user.name ?? ""}
            email={user.email}
            isGuest={user.isGuest}
            guestExpiresAt={guestExpiresAt}
          />
        </div>
      )}
    </div>
  );
}
