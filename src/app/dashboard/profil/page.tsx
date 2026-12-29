import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { loadAccountInvites } from "@/lib/account-invites";
import { loadAccountSecurity } from "@/lib/account-security";
import { GUEST_TTL_DAYS } from "@/lib/guest";
import { getSessionUser } from "@/lib/user";
import { ProfileSettings } from "@/components/ProfileSettings";
import { resolvePalette } from "@/lib/palette";
import { PaletteToggle } from "@/components/PaletteToggle";
import { PatternPicker } from "@/components/PatternPicker";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FreeAmountPeriodToggle } from "@/components/FreeAmountPeriodToggle";
import { SubPageHeader } from "@/components/shell/SubPageHeader";
import { Card } from "@/components/ui";
import { SettingsTabs } from "@/components/SettingsTabs";
import { parseSettingsTab, visibleSettingsTabs } from "@/lib/settings-tabs";
import { loadBankStatus } from "@/lib/bank/actions";
import { BankSettings } from "@/components/bank/BankSettings";
import { ConsentHint } from "@/components/bank/ConsentHint";
import { loadConsentAttention } from "@/lib/bank/attention";
import { pushConfig } from "@/lib/push/config";

export default async function ProfilPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; passwort?: string | string[] }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  // Kostet keine eigene Abfrage – siehe getSessionUser.
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const [bank, attention, params] = await Promise.all([
    loadBankStatus(),
    loadConsentAttention(),
    searchParams,
  ]);
  const tab = parseSettingsTab(params.tab, bank.enabled);

  const [security, invites] =
    tab === "konto" && !user.isGuest
      ? await Promise.all([loadAccountSecurity(user.id), loadAccountInvites(user.id)])
      : [null, null];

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
      <SubPageHeader backHref="/dashboard" backLabel="Monat" title="Einstellungen" />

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
            <span className="text-body">Übrig anzeigen</span>
            <FreeAmountPeriodToggle period={user.freeAmountPeriod} />
          </div>
        </Card>
      )}

      {tab === "bank" && bank.enabled && (
        <BankSettings
          connections={bank.connections}
          hasCredential={bank.hasCredential}
          hasPasskey={bank.hasPasskey}
          pushKey={pushConfig()?.publicKey ?? null}
        />
      )}

      {tab === "konto" && (
        <div className="mt-4">
          {/* A new password closes its sheet: the key changes with it. */}
          <ProfileSettings
            key={user.sessionVersion}
            name={user.name ?? ""}
            email={user.email}
            security={security}
            invites={invites}
            guestExpiresAt={guestExpiresAt}
            passwordChanged={params.passwort === "neu"}
          />
        </div>
      )}
    </div>
  );
}
