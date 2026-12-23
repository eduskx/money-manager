/**
 * Tabs of the settings page (S7, Edu's pick A, 2026-12-20): a segmented
 * control under the title instead of one long page. The tab lives in the URL
 * (?tab=), so the back button, reloads and deep links (consent reminder,
 * back link of the standard plan) land on the right one.
 *
 * No "Budget" tab since P3 (Edu, 2026-12-21): it only held the link to the
 * Monatsgrundlage, which now sits in the Monat tab. An old ?tab=budget link
 * falls back to the first tab.
 */
export const SETTINGS_TABS = ["darstellung", "bank", "konto"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export const SETTINGS_TAB_LABEL: Record<SettingsTab, string> = {
  darstellung: "Darstellung",
  bank: "Bank",
  konto: "Konto",
};

/** The tabs this member sees: "Bank" only while bank sync is on. */
export function visibleSettingsTabs(bankEnabled: boolean): SettingsTab[] {
  return SETTINGS_TABS.filter((t) => t !== "bank" || bankEnabled);
}

/** The ?tab= value, or the first tab when it is missing, unknown or hidden. */
export function parseSettingsTab(raw: string | string[] | undefined, bankEnabled: boolean): SettingsTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const tabs = visibleSettingsTabs(bankEnabled);
  return tabs.find((t) => t === value) ?? tabs[0];
}

export function settingsHref(tab: SettingsTab): string {
  return tab === "darstellung" ? "/dashboard/profil" : `/dashboard/profil?tab=${tab}`;
}

/** Where a password change ends: the same tab, with a note that it worked. */
export const PASSWORD_CHANGED_HREF = `${settingsHref("konto")}&passwort=neu`;
