import type { FreeAmountPeriod } from "@prisma/client";

/**
 * What the free amount means per day or per week for the rest of the month
 * (the line under the start page ring). `null` when there is no sensible
 * figure: a past month, nothing left, or no days left.
 *
 * Per week = the daily amount times 7, but never more than what is free: in
 * the last days of a month a whole week does not fit any more.
 */
export function freeAmountPer(
  free: number,
  daysLeft: number | null,
  period: FreeAmountPeriod,
): { amount: number; unit: "Tag" | "Woche" } | null {
  if (daysLeft === null || daysLeft <= 0 || free <= 0) return null;
  const perDay = free / daysLeft;
  if (period === "WEEK") return { amount: Math.min(free, perDay * 7), unit: "Woche" };
  return { amount: perDay, unit: "Tag" };
}

export function isFreeAmountPeriod(value: unknown): value is FreeAmountPeriod {
  return value === "DAY" || value === "WEEK";
}
