// Display helpers for bank connections. Client-safe and pure; the server
// formats with them, so server and client render the same text.

import type { AccountRole } from "./roles";
import { connectionState, type ConnectionState } from "./status";

const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" });
const shortDayFormat = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "Europe/Berlin" });

/** "gerade eben", "vor 5 Min.", "vor 3 Std.", "am 14. Dez.", or null if never. */
export function lastSyncLabel(at: Date | null, now: Date): string | null {
  if (!at) return null;
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `vor ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  return `am ${shortDayFormat.format(at)}`;
}

/** "DE12 3456 …" → "DE12 •••• 4321". Null stays null. */
export function maskIban(iban: string | null): string | null {
  if (!iban) return null;
  const compact = iban.replace(/\s+/g, "");
  if (compact.length < 8) return compact;
  return `${compact.slice(0, 4)} •••• ${compact.slice(-4)}`;
}

/** Up to three letters for the bank tile, e.g. "DKB", "ING", "S" (Sparkasse). */
export function bankInitials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0];
  if (first.length <= 4 && first === first.toUpperCase()) return first;
  return words
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join("");
}

export type AccountView = {
  id: string;
  label: string;
  iban: string | null;
  role: AccountRole;
  /** The savings account it feeds (role SAVINGS). */
  savings: { id: string; name: string } | null;
  /** The chip: "Budget", "Sparen · Tagesgeld", "Nicht verwendet". */
  roleLabel: string;
  /** The bank calls it a savings account. */
  bankSaysSavings: boolean;
};

/** The chip text for an account's role. */
export function roleLabel(role: AccountRole, savingsName: string | null): string {
  if (role === "SAVINGS") return savingsName ? `Sparen · ${savingsName}` : "Sparen";
  return role === "UNUSED" ? "Nicht verwendet" : "Budget";
}

export type ConnectionView = {
  id: string;
  bank: string;
  initials: string;
  /** "DKB · Girokonto" (first account; "+1" when there are more). */
  title: string;
  accounts: AccountView[];
  state: ConnectionState;
  /** The status line under the title. */
  status: string;
  /** One line for the Umsätze tab: "DKB · vor 5 Min." or "DKB · Endet morgen". */
  summary: string;
  validUntilLabel: string;
};

export function connectionView(
  c: {
    id: string;
    bank: string;
    validUntil: Date;
    invalidSince: Date | null;
    lastSyncedAt: Date | null;
    accounts: {
      id: string;
      name: string | null;
      iban: string | null;
      role: AccountRole;
      cashAccountType: string | null;
      savingsAccount: { id: string; name: string } | null;
    }[];
  },
  now: Date,
): ConnectionView {
  const state = connectionState(c, now);
  const accounts = c.accounts.map(
    (a): AccountView => ({
      id: a.id,
      label: a.name ?? "Konto",
      iban: maskIban(a.iban),
      role: a.role,
      savings: a.savingsAccount,
      roleLabel: roleLabel(a.role, a.savingsAccount?.name ?? null),
      bankSaysSavings: a.cashAccountType?.toUpperCase() === "SVGS",
    }),
  );
  const extra = accounts.length > 1 ? ` +${accounts.length - 1}` : "";
  const title = accounts.length ? `${c.bank} · ${accounts[0].label}${extra}` : c.bank;
  const synced = lastSyncLabel(c.lastSyncedAt, now);

  let status: string;
  if (state.kind === "expired") status = "Freigabe abgelaufen";
  else if (state.kind === "expiring")
    status = state.daysLeft === 1 ? "Endet morgen" : `Endet in ${state.daysLeft} Tagen`;
  else status = synced ? `Abgerufen ${synced}` : "Noch nicht abgerufen";

  return {
    id: c.id,
    bank: c.bank,
    initials: bankInitials(c.bank),
    title,
    accounts,
    state,
    status,
    summary: `${c.bank} · ${state.kind === "active" ? (synced ?? "noch nicht abgerufen") : status}`,
    validUntilLabel: dayFormat.format(c.validUntil),
  };
}

/** What the callback reported (`?bank=`), as a short message. */
export const CALLBACK_MESSAGE: Record<string, { text: string; ok: boolean }> = {
  connected: { text: "Bank verbunden. Deine Umsätze sind da.", ok: true },
  cancelled: { text: "Abgebrochen. Es wurde nichts verbunden.", ok: false },
  expired: { text: "Die Freigabe hat zu lange gedauert. Bitte versuch es noch einmal.", ok: false },
  "no-accounts": {
    text: "Keine freigegebenen Konten. Verknüpfe das Konto zuerst in deiner Enable-Banking-App.",
    ok: false,
  },
  failed: { text: "Das Verbinden hat nicht geklappt. Bitte versuch es noch einmal.", ok: false },
};
