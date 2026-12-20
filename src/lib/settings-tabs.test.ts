import { describe, expect, it } from "vitest";

import { parseSettingsTab, settingsHref, visibleSettingsTabs } from "./settings-tabs";

describe("settings tabs", () => {
  it("hides the bank tab while bank sync is off", () => {
    expect(visibleSettingsTabs(false)).toEqual(["darstellung", "budget", "konto"]);
    expect(visibleSettingsTabs(true)).toEqual(["darstellung", "budget", "bank", "konto"]);
  });

  it("falls back to the first tab for missing, unknown or hidden values", () => {
    expect(parseSettingsTab(undefined, true)).toBe("darstellung");
    expect(parseSettingsTab("foo", true)).toBe("darstellung");
    expect(parseSettingsTab("bank", false)).toBe("darstellung");
    expect(parseSettingsTab("bank", true)).toBe("bank");
    expect(parseSettingsTab(["konto", "budget"], false)).toBe("konto");
  });

  it("keeps the default tab's URL clean", () => {
    expect(settingsHref("darstellung")).toBe("/dashboard/profil");
    expect(settingsHref("budget")).toBe("/dashboard/profil?tab=budget");
  });
});
