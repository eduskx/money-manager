// Display helpers for rules. Plain functions, usable on server and client.

import type { SectionLabels } from "@/lib/section-labels";
import type { RuleTarget } from "@/lib/transaction-rules";

export function targetLabel(target: RuleTarget | null, sections: SectionLabels): string {
  if (!target) return "Unvollständig";
  if (target.ignore) return "Ignorieren";
  if (target.section === "EXPENSE") return target.columnName;
  return sections[target.section].one;
}

export function sameTarget(a: RuleTarget | null, b: RuleTarget): boolean {
  if (!a || a.ignore !== b.ignore) return false;
  if (a.ignore || b.ignore) return true;
  if (a.section !== b.section) return false;
  return a.section !== "EXPENSE" || b.section !== "EXPENSE" || a.columnName === b.columnName;
}

export function countLabel(n: number): string {
  return n === 1 ? "1 Umsatz" : `${n} Umsätze`;
}
