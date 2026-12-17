// When and what to remind a member about a bank consent that ends.
// Client-safe and pure: the daily cron, the profile badge and the hints all
// read the same rules.

import type { ConnectionState } from "./status";

/**
 * Days before the end at which a push goes out, latest stage last.
 * 0 = the consent has ended (or the bank revoked it early).
 * The first stage equals RENEW_WARNING_DAYS, so the push and the in-app hint
 * appear on the same day.
 */
export const REMINDER_STAGES = [14, 3, 1, 0] as const;

/**
 * The stage a connection is in: the smallest stage it has reached, or null
 * while the end is further away than the first stage.
 */
export function reminderStage(state: ConnectionState): number | null {
  if (state.kind === "expired") return 0;
  const reached = REMINDER_STAGES.filter((s) => s > 0 && state.daysLeft <= s);
  return reached.length ? Math.min(...reached) : null;
}

/** Push only when the connection reached a stage that was not pushed yet. */
export function isReminderDue(stage: number | null, remindedStage: number | null): stage is number {
  if (stage === null) return false;
  return remindedStage === null || stage < remindedStage;
}

/** Does the member have to act? Drives the badge on the profile avatar. */
export function needsAttention(state: ConnectionState): boolean {
  return state.kind !== "active";
}

export type ReminderText = { title: string; body: string };

/** "endet morgen", "endet in 3 Tagen". */
export function endsIn(daysLeft: number): string {
  return daysLeft === 1 ? "endet morgen" : `endet in ${daysLeft} Tagen`;
}

/**
 * Text of the push. It names only the bank: a notification can appear on a
 * locked screen, so no amounts, accounts or balances.
 */
export function reminderText(bank: string, state: ConnectionState): ReminderText {
  if (state.kind === "expired") {
    return {
      title: "Bankfreigabe abgelaufen",
      body: `Neue ${bank}-Umsätze kommen erst wieder, wenn du die Freigabe verlängerst.`,
    };
  }
  return {
    title: "Bankfreigabe läuft ab",
    body: `Deine ${bank}-Freigabe ${endsIn(state.daysLeft)}. Tippe, um sie zu verlängern.`,
  };
}
