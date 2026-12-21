import { describe, expect, it } from "vitest";

import { parseSettingsTab, settingsHref, visibleSettingsTabs } from "./settings-tabs";

describe("settings tabs", () => {
  it("hides the bank tab while bank sync is off", () => {
    expect(visibleSettingsTabs(false)).toEqual(["darstellung", "konto"]);
    expect(visibleSettingsTabs(true)).toEqual(["darstellung", "bank", "konto"]);
  });

  it("falls back to the first tab for missing, unknown or hidden values", () => {
    expect(parseSettingsTab(undefined, true)).toBe("darstellung");
    expect(parseSettingsTab("foo", true)).toBe("darstellung");
    expect(parseSettingsTab("bank", false)).toBe("darstellung");
    expect(parseSettingsTab("bank", true)).toBe("bank");
    expect(parseSettingsTab(["konto", "bank"], false)).toBe("konto");
    // The Budget tab is gone (P3): old links land on the first tab.
    expect(parseSettingsTab("budget", true)).toBe("darstellung");
  });

  it("keeps the default tab's URL clean", () => {
    expect(settingsHref("darstellung")).toBe("/dashboard/profil");
    expect(settingsHref("konto")).toBe("/dashboard/profil?tab=konto");
  });
});
