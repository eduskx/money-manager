"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";

import { undoRemoveRule, type RuleTargetInput } from "@/lib/category-rule-actions";
import type { RuleView } from "@/lib/category-rules";
import type { RuleTarget } from "@/lib/transaction-rules";
import { IconChevronRight, IconSearch } from "@/components/icons";
import { Button, Card, Chip, cx, focusRing, Sheet, Toast, useToast } from "@/components/ui";

/** Show the search field from this many rules on. */
const SEARCH_FROM = 8;

import { countLabel, sameTarget, targetLabel } from "./rule-labels";
import { takeDeletedRule } from "./rule-undo";
import { useSectionLabels } from "@/components/SectionLabelsProvider";
import type { SectionLabels } from "@/lib/section-labels";

function matches(rule: RuleView, query: string, sections: SectionLabels): boolean {
  const q = query.trim().toLocaleLowerCase("de-DE");
  if (!q) return true;
  return (
    rule.label.toLocaleLowerCase("de-DE").includes(q) ||
    targetLabel(rule.target, sections).toLocaleLowerCase("de-DE").includes(q)
  );
}

/** Sections follow the plan's columns, then income, reserves, ignored. */
function groupOf(target: RuleTarget | null, columnNames: string[]): { key: string; order: number } {
  if (!target) return { key: "none", order: Infinity };
  if (target.ignore) return { key: "ignore", order: columnNames.length + 3 };
  if (target.section !== "EXPENSE") {
    return { key: target.section, order: columnNames.length + (target.section === "INCOME" ? 1 : 2) };
  }
  const i = columnNames.indexOf(target.columnName);
  return { key: `column:${target.columnName}`, order: i >= 0 ? i : columnNames.length };
}

/**
 * The household's learned merchant rules, one section per target (columns
 * in plan order, then Einnahme, Rücklage, Ignorieren). A tap opens the
 * rule: its transactions, where it points, delete. A rule deleted there
 * comes back here with "Rückgängig" in the toast.
 */
export function RuleList({ rules, columnNames }: { rules: RuleView[]; columnNames: string[] }) {
  const sections = useSectionLabels();
  const [query, setQuery] = useState("");
  const [, startTransition] = useTransition();
  const toast = useToast();
  const { show } = toast;

  useEffect(() => {
    const deleted = takeDeletedRule();
    if (!deleted) return;
    show({
      text: "Regel gelöscht",
      action: { label: "Rückgängig", onAction: () => startTransition(() => undoRemoveRule(deleted)) },
    });
  }, [show]);

  const visible = useMemo(() => rules.filter((r) => matches(r, query, sections)), [rules, query, sections]);

  const groups = useMemo(() => {
    // By target, not by its label: a category can carry the same name as a
    // renamed Einnahmen.
    const map = new Map<string, { title: string; order: number; items: RuleView[] }>();
    for (const r of visible) {
      const title = targetLabel(r.target, sections);
      const { key, order } = groupOf(r.target, columnNames);
      const group = map.get(key) ?? { title, order, items: [] };
      group.items.push(r);
      map.set(key, group);
    }
    return Array.from(map, ([key, g]) => ({ key, ...g })).sort((a, b) => a.order - b.order);
  }, [visible, columnNames, sections]);

  return (
    <>
      {rules.length >= SEARCH_FROM && (
        <label className="relative mt-4 block">
          <span className="sr-only">Regeln durchsuchen</span>
          <IconSearch className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Händler oder Kategorie suchen"
            className={cx(
              "block min-h-12 w-full rounded-field border border-line bg-surface pr-3.5 pl-11 text-base text-ink",
              "placeholder:text-faint outline-none focus:border-accent focus:ring-2 focus:ring-accent/25",
            )}
          />
        </label>
      )}

      {visible.length === 0 ? (
        <Card className="mt-4 text-callout text-muted">Keine Regel passt zu „{query.trim()}“.</Card>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="mt-4">
            <h2 className="mx-1 mb-2 flex items-baseline justify-between text-callout font-semibold text-muted">
              <span>{g.title}</span>
              <span className="text-caption tabular-nums">{g.items.length}</span>
            </h2>
            <Card padding="none" className="px-2 py-1.5">
              <ul>
                {g.items.map((r) => (
                  <li key={r.id}>
                    <RuleRow rule={r} />
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        ))
      )}

      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}

function RuleRow({ rule }: { rule: RuleView }) {
  const sections = useSectionLabels();
  return (
    <Link
      href={`/dashboard/umsaetze/regeln/${rule.id}`}
      aria-label={`${rule.label}: ${targetLabel(rule.target, sections)}${rule.columnMissing ? " (Kategorie fehlt)" : ""}, ${countLabel(rule.count)}`}
      className={cx(
        "flex min-h-14 w-full items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken",
        "transition-colors duration-(--motion-fast) ease-standard",
        focusRing,
      )}
    >
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold">
        {rule.label.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold">{rule.label}</span>
        <span className="block truncate text-caption text-muted">
          {countLabel(rule.count)}
          {rule.suggested && " · Vorschlag von Claude"}
          {rule.columnMissing && <span className="font-semibold text-warning"> · Kategorie fehlt</span>}
        </span>
      </span>
      <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />
    </Link>
  );
}

export function RuleSheet({
  rule,
  columnNames,
  busy,
  onClose,
  onChoose,
  onDelete,
}: {
  rule: RuleView | null;
  columnNames: string[];
  busy: boolean;
  onClose: () => void;
  onChoose: (rule: RuleView, target: RuleTargetInput) => void;
  onDelete: (rule: RuleView) => void;
}) {
  const sections = useSectionLabels();
  // The target just tapped is marked at once, while the rule still saves.
  const [tapped, setTapped] = useState<RuleTarget | null>(null);
  const shown = (busy && tapped) || rule?.target;
  function choose(from: RuleView, target: RuleTarget) {
    setTapped(target);
    onChoose(from, target);
  }
  // A rule may point to a column the current month no longer has: still
  // offer it, so the sheet shows what the rule does today.
  const current = rule?.target && !rule.target.ignore && rule.target.section === "EXPENSE" ? rule.target.columnName : null;
  const names = current && !columnNames.includes(current) ? [...columnNames, current] : columnNames;

  return (
    <Sheet open={rule !== null} onClose={onClose} title={rule?.label ?? "Regel"}>
      {rule && (
        <>
          <p className="mx-1 -mt-1 text-caption text-muted">
            {rule.suggested
              ? `Claude hat ${rule.label} zugeordnet. Passt es nicht, tipp einfach das richtige Ziel an.`
              : `Neue Umsätze von ${rule.label} landen automatisch hier.`}{" "}
            {countLabel(rule.count)} bisher.
          </p>

          <fieldset className="mt-5" disabled={busy}>
            <legend className="mx-1 text-caption font-semibold text-muted">Kategorie</legend>
            {names.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {names.map((name) => {
                  const target: RuleTarget = { ignore: false, section: "EXPENSE", columnName: name };
                  const missing = name === current && rule.columnMissing;
                  return (
                    <Chip
                      key={name}
                      selected={shown != null && sameTarget(shown, target)}
                      onClick={() => choose(rule, target)}
                      className={cx(missing && "ring-2 ring-warning ring-inset")}
                    >
                      {name}
                      {missing && <span className="sr-only"> (fehlt im aktuellen Monat)</span>}
                    </Chip>
                  );
                })}
              </div>
            ) : (
              <p className="mx-1 mt-2 text-callout text-muted">Noch keine Kategorien.</p>
            )}
            {rule.columnMissing && (
              <p className="mx-1 mt-2 text-caption text-warning">
                „{current}“ gibt es diesen Monat nicht. Solange landen die Umsätze unter „Zu prüfen“.
              </p>
            )}
          </fieldset>

          <fieldset className="mt-5" disabled={busy}>
            <legend className="mx-1 text-caption font-semibold text-muted">Oder</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                [
                  { ignore: false, section: "INCOME" },
                  { ignore: false, section: "RUECKLAGE" },
                  { ignore: true },
                ] as const
              ).map((target) => (
                <Chip
                  key={target.ignore ? "ignore" : target.section}
                  selected={shown != null && sameTarget(shown, target)}
                  onClick={() => choose(rule, target)}
                >
                  {targetLabel(target, sections)}
                </Chip>
              ))}
            </div>
          </fieldset>

          <p className="mx-1 mt-5 text-caption text-muted">
            Was die App zugeordnet hat, zieht mit um. Was du selbst zugeordnet hast, bleibt.
          </p>

          <Button
            variant="ghost"
            block
            className="mt-3 text-red-700 dark:text-red-400"
            onClick={() => {
              setTapped(null);
              onDelete(rule);
            }}
            disabled={busy}
          >
            Regel löschen
          </Button>
        </>
      )}
    </Sheet>
  );
}
