import { parseAmount } from "@/lib/calc";

/**
 * A new entry can be saved once it has a name and an amount the app can read
 * (plain "12,50" or a formula like "=60+30"). The confirm check in `AddEntry`
 * only appears then, so nobody taps an empty row's button by mistake.
 */
export function isNewEntryReady(label: string, amount: string): boolean {
  return label.trim().length > 0 && parseAmount(amount) !== null;
}
