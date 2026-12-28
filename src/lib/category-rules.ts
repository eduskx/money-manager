// Managing learned merchant rules (the "Regeln" page): list them, change
// where one points, delete one. Rules are learned in assignTransaction
// (transactions.ts); this file only edits what is already there.
//
// Every function takes the household id from the caller, which has already
// checked the member's role (category-rule-actions.ts).

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { applyRules, categorizeInbox } from "@/lib/transactions";
import { loadMerchantNames } from "@/lib/merchant-names";
import { findColumnByName, resolveTarget, ruleTarget, type MerchantNames, type RuleTarget } from "@/lib/transaction-rules";

/** One rule as the page shows it. */
export type RuleView = {
  id: string;
  label: string;
  target: RuleTarget | null;
  /** Transactions this rule assigned (not the ones assigned by hand). */
  count: number;
  /** EXPENSE rule whose column name is not in the current month. */
  columnMissing: boolean;
  /** Created by the optional Claude step and unchanged since. */
  suggested: boolean;
};

export type RulesPage = {
  rules: RuleView[];
  /** Column names a rule can point to: those of the newest budget month. */
  columnNames: string[];
};

/** Column names of the newest budget month (or of the template, if none). */
async function currentColumnNames(householdId: string): Promise<string[]> {
  const month =
    (await prisma.month.findFirst({
      where: { householdId, isTemplate: false },
      orderBy: [{ year: "desc" }, { month: "desc" }],
      select: { columns: { select: { name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
    })) ??
    (await prisma.month.findFirst({
      where: { householdId, isTemplate: true },
      select: { columns: { select: { name: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
    }));
  return month?.columns.map((c) => c.name) ?? [];
}

const RULE_SELECT = {
  id: true,
  key: true,
  label: true,
  ignore: true,
  section: true,
  columnName: true,
  _count: { select: { transactions: true } },
} satisfies Prisma.CategoryRuleSelect;

type RuleRow = Prisma.CategoryRuleGetPayload<{ select: typeof RULE_SELECT }>;

function toRuleView(
  r: RuleRow,
  columnNames: string[],
  guessByKey: Map<string, string | null>,
  names: MerchantNames,
): RuleView {
  const target = ruleTarget(r);
  return {
    id: r.id,
    // A rule key is a merchant name key, so an own name applies here too.
    label: names.get(r.key) ?? r.label,
    target,
    count: r._count.transactions,
    columnMissing:
      target !== null && !target.ignore && target.section === "EXPENSE"
        ? findColumnByName(columnNames.map((name) => ({ name })), target.columnName) === null
        : false,
    // A rule is Claude's suggestion while it still says what Claude said.
    suggested: !r.ignore && r.section === "EXPENSE" && r.columnName !== null && guessByKey.get(r.key) === r.columnName,
  };
}

async function guessesByKey(householdId: string, key?: string): Promise<Map<string, string | null>> {
  const guesses = await prisma.merchantGuess.findMany({
    where: { householdId, columnName: { not: null }, ...(key ? { key } : {}) },
    select: { key: true, columnName: true },
  });
  return new Map(guesses.map((g) => [g.key, g.columnName]));
}

export async function loadRules(householdId: string): Promise<RulesPage> {
  const [rows, columnNames, guessByKey, names] = await Promise.all([
    prisma.categoryRule.findMany({ where: { householdId }, select: RULE_SELECT }),
    currentColumnNames(householdId),
    guessesByKey(householdId),
    loadMerchantNames(householdId),
  ]);
  const rules = rows
    .map((r) => toRuleView(r, columnNames, guessByKey, names))
    .sort((a, b) => a.label.localeCompare(b.label, "de-DE", { sensitivity: "base" }));
  return { rules, columnNames };
}

/** One rule of the household for its detail page, or null. */
export async function loadRule(
  householdId: string,
  ruleId: string,
): Promise<{ rule: RuleView; columnNames: string[] } | null> {
  const row = await prisma.categoryRule.findFirst({ where: { id: ruleId, householdId }, select: RULE_SELECT });
  if (!row) return null;
  const [columnNames, guessByKey, names] = await Promise.all([
    currentColumnNames(householdId),
    guessesByKey(householdId, row.key),
    loadMerchantNames(householdId),
  ]);
  return { rule: toRuleView(row, columnNames, guessByKey, names), columnNames };
}

export async function countRules(householdId: string): Promise<number> {
  return prisma.categoryRule.count({ where: { householdId } });
}

function targetData(target: RuleTarget) {
  return {
    ignore: target.ignore,
    section: target.ignore ? null : target.section,
    columnName: !target.ignore && target.section === "EXPENSE" ? target.columnName : null,
  };
}

const UNASSIGNED = { ignored: false, monthId: null, section: null, columnId: null, ruleId: null, autoReason: null };

/**
 * Points a rule somewhere else (a Claude suggestion then counts as the
 * person's own rule). Transactions the rule assigned move along
 * (in the month they count for now); one whose month lacks the new column
 * goes back to the inbox. Manual decisions are never touched. Afterwards
 * the rule runs over the inbox again. Returns how many transactions moved,
 * or null when the rule is not in this household.
 */
export async function updateRule(
  householdId: string,
  ruleId: string,
  target: RuleTarget,
): Promise<{ moved: number } | null> {
  return prisma.$transaction(async (db) => {
    const rule = await db.categoryRule.findFirst({ where: { id: ruleId, householdId }, select: { id: true } });
    if (!rule) return null;
    await db.categoryRule.update({ where: { id: rule.id }, data: targetData(target) });

    const assigned = await db.transaction.findMany({
      where: { householdId, ruleId: rule.id },
      select: { id: true, monthId: true, bookingDate: true },
    });

    let moved = 0;
    if (target.ignore) {
      const res = await db.transaction.updateMany({
        where: { householdId, ruleId: rule.id },
        data: { ignored: true, monthId: null, section: null, columnId: null, autoReason: null },
      });
      moved = res.count;
    } else if (assigned.length > 0) {
      // The month each transaction counts for: where it is now, else its
      // booking month (it was ignored before).
      const months = await db.month.findMany({
        where: {
          householdId,
          isTemplate: false,
          OR: assigned.map((t) =>
            t.monthId
              ? { id: t.monthId }
              : { year: t.bookingDate.getUTCFullYear(), month: t.bookingDate.getUTCMonth() + 1 },
          ),
        },
        select: { id: true, year: true, month: true, columns: { select: { id: true, name: true } } },
      });
      const byId = new Map(months.map((m) => [m.id, m]));
      const byKey = new Map(months.map((m) => [`${m.year}-${m.month}`, m]));

      const groups = new Map<string, { data: Prisma.TransactionUncheckedUpdateManyInput; ids: string[] }>();
      for (const t of assigned) {
        const month = t.monthId
          ? byId.get(t.monthId)
          : byKey.get(`${t.bookingDate.getUTCFullYear()}-${t.bookingDate.getUTCMonth() + 1}`);
        const assignment = month ? resolveTarget(target, month.columns) : null;
        const data: Prisma.TransactionUncheckedUpdateManyInput =
          month && assignment && !assignment.ignored
            ? { ignored: false, monthId: month.id, section: assignment.section, columnId: assignment.columnId, autoReason: null }
            : UNASSIGNED;
        const key = JSON.stringify(data);
        const group = groups.get(key) ?? { data, ids: [] };
        group.ids.push(t.id);
        groups.set(key, group);
      }
      for (const { data, ids } of groups.values()) {
        const res = await db.transaction.updateMany({
          where: { id: { in: ids }, householdId, ruleId: rule.id },
          data,
        });
        moved += res.count;
      }
    }

    // Rows that went back to the inbox get every automatic step again.
    await categorizeInbox(db, householdId);
    return { moved };
  });
}

/** What undoing a delete needs to bring the rule back. */
export type DeletedRule = { key: string; label: string; target: RuleTarget; monthOffset?: number };

/**
 * Deletes a rule. Transactions it assigned keep their place (they just no
 * longer count as assigned by a rule); new ones from this merchant land in
 * the inbox again.
 */
export async function deleteRule(householdId: string, ruleId: string): Promise<DeletedRule | null> {
  const rule = await prisma.categoryRule.findFirst({ where: { id: ruleId, householdId } });
  if (!rule) return null;
  const target = ruleTarget(rule);
  await prisma.categoryRule.deleteMany({ where: { id: rule.id, householdId } });
  return target ? { key: rule.key, label: rule.label, target, monthOffset: rule.monthOffset } : null;
}

/** Undo for deleteRule: recreates the rule unless one was learned meanwhile. */
export async function restoreRule(householdId: string, deleted: DeletedRule): Promise<boolean> {
  const res = await prisma.categoryRule.createMany({
    data: [{ householdId, key: deleted.key, label: deleted.label, monthOffset: deleted.monthOffset, ...targetData(deleted.target) }],
    skipDuplicates: true,
  });
  if (res.count > 0) await applyRules(prisma, householdId);
  return res.count > 0;
}

