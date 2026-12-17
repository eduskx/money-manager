// Hands a deleted rule from its detail page to the rules list, which shows
// the "Rückgängig" toast after the navigation. Module state lives as long
// as the page in the browser, which is exactly as long as undo makes sense.

import type { DeletedRule } from "@/lib/category-rules";

let pending: DeletedRule | null = null;

export function rememberDeletedRule(rule: DeletedRule): void {
  pending = rule;
}

/** The rule deleted last, once; null afterwards. */
export function takeDeletedRule(): DeletedRule | null {
  const rule = pending;
  pending = null;
  return rule;
}
