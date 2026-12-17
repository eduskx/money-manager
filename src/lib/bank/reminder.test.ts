import { describe, expect, it } from "vitest";

import { isReminderDue, needsAttention, reminderStage, reminderText } from "./reminder";
import { connectionState } from "./status";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-17T07:00:00Z");
const stateIn = (days: number) => connectionState({ validUntil: new Date(now.getTime() + days * DAY), invalidSince: null }, now);

describe("reminderStage", () => {
  it("is null while the end is more than 14 days away", () => {
    expect(reminderStage(stateIn(15))).toBeNull();
  });

  it("picks the smallest stage reached", () => {
    expect(reminderStage(stateIn(14))).toBe(14);
    expect(reminderStage(stateIn(5))).toBe(14);
    expect(reminderStage(stateIn(3))).toBe(3);
    expect(reminderStage(stateIn(2))).toBe(3);
    expect(reminderStage(stateIn(1))).toBe(1);
  });

  it("is 0 once ended or revoked early", () => {
    expect(reminderStage(stateIn(-1))).toBe(0);
    expect(
      reminderStage(connectionState({ validUntil: new Date(now.getTime() + 90 * DAY), invalidSince: now }, now)),
    ).toBe(0);
  });
});

describe("isReminderDue", () => {
  it("sends each stage once, never going back up", () => {
    expect(isReminderDue(14, null)).toBe(true);
    expect(isReminderDue(14, 14)).toBe(false);
    expect(isReminderDue(3, 14)).toBe(true);
    expect(isReminderDue(14, 3)).toBe(false);
    expect(isReminderDue(0, 1)).toBe(true);
    expect(isReminderDue(null, null)).toBe(false);
  });

  it("skips stages missed in between (cron down): only the current one", () => {
    // 20 days left on day one, then the cron is down until 2 days are left:
    // one push for stage 3, none for 14.
    expect(reminderStage(stateIn(2))).toBe(3);
    expect(isReminderDue(3, null)).toBe(true);
  });
});

describe("reminderText", () => {
  it("names the bank and the days, nothing financial", () => {
    expect(reminderText("DKB", stateIn(3))).toEqual({
      title: "Bankfreigabe läuft ab",
      body: "Deine DKB-Freigabe endet in 3 Tagen. Tippe, um sie zu verlängern.",
    });
    expect(reminderText("DKB", stateIn(1)).body).toContain("endet morgen");
    expect(reminderText("DKB", stateIn(-1)).title).toBe("Bankfreigabe abgelaufen");
  });
});

describe("needsAttention", () => {
  it("from 14 days before the end", () => {
    expect(needsAttention(stateIn(15))).toBe(false);
    expect(needsAttention(stateIn(14))).toBe(true);
    expect(needsAttention(stateIn(-3))).toBe(true);
  });
});
