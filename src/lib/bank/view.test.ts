import { describe, expect, it } from "vitest";

import { bankInitials, connectionView, lastSyncLabel, ibanEnding, roleLabel } from "./view";

const now = new Date("2026-12-16T12:00:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe("lastSyncLabel", () => {
  it("speaks in minutes, hours, then dates", () => {
    expect(lastSyncLabel(null, now)).toBeNull();
    expect(lastSyncLabel(ago(0), now)).toBe("gerade eben");
    expect(lastSyncLabel(ago(5), now)).toBe("vor 5 Min.");
    expect(lastSyncLabel(ago(180), now)).toBe("vor 3 Std.");
    expect(lastSyncLabel(new Date("2026-12-14T10:00:00Z"), now)).toBe("am 14. Dez.");
  });
});

describe("ibanEnding / bankInitials", () => {
  it("shows only the end of an IBAN", () => {
    expect(ibanEnding("4321")).toBe("•••• 4321");
    expect(ibanEnding(null)).toBeNull();
  });

  it("keeps short uppercase names and abbreviates the rest", () => {
    expect(bankInitials("DKB")).toBe("DKB");
    expect(bankInitials("ING")).toBe("ING");
    expect(bankInitials("Sparkasse KölnBonn")).toBe("SK");
    expect(bankInitials("Deutsche Bank")).toBe("DB");
  });
});

const acc = (id: string, name: string, ibanLast4: string | null) => ({
  id,
  name,
  ibanLast4,
  role: "BUDGET" as const,
  cashAccountType: null,
  savingsAccount: null,
});

describe("connectionView", () => {
  const base = {
    id: "c1",
    bank: "DKB",
    validUntil: inDays(100),
    invalidSince: null,
    lastSyncedAt: ago(5),
    accounts: [acc("a1", "Girokonto", "4321")],
  };

  it("shows the last sync for an active connection", () => {
    expect(connectionView(base, now)).toMatchObject({
      title: "DKB · Girokonto",
      status: "Abgerufen vor 5 Min.",
      summary: "DKB · vor 5 Min.",
      initials: "DKB",
      accounts: [{ label: "Girokonto", iban: "•••• 4321" }],
    });
  });

  it("warns before and after the consent ends", () => {
    expect(connectionView({ ...base, validUntil: inDays(9) }, now).status).toBe("Endet in 9 Tagen");
    expect(connectionView({ ...base, validUntil: inDays(1) }, now).status).toBe("Endet morgen");
    expect(connectionView({ ...base, invalidSince: now }, now).status).toBe("Freigabe abgelaufen");
    expect(connectionView({ ...base, validUntil: inDays(1) }, now).summary).toBe("DKB · Endet morgen");
  });

  it("counts extra accounts in the title", () => {
    const view = connectionView({ ...base, accounts: [...base.accounts, acc("a2", "Kreditkarte", null)] }, now);
    expect(view.title).toBe("DKB · Girokonto +1");
  });
});

describe("roleLabel", () => {
  it("names the role and the savings account", () => {
    expect(roleLabel("BUDGET", null)).toBe("Budget");
    expect(roleLabel("SAVINGS", "Tagesgeld")).toBe("Sparen · Tagesgeld");
    expect(roleLabel("UNUSED", null)).toBe("Nicht verwendet");
  });
});
