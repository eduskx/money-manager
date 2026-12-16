"use client";

import { useMemo, useState, useTransition } from "react";

import { changeRuleTarget, removeRule, undoRemoveRule, type RuleTargetInput } from "@/lib/category-rule-actions";
import type { RuleView } from "@/lib/category-rules";
import type { RuleTarget } from "@/lib/transaction-rules";
import { IconChevronRight, IconSearch } from "@/components/icons";
import { Button, Card, Chip, cx, focusRing, Sheet, Toast, useToast } from "@/components/ui";

/** Show the search field from this many rules on. */
const SEARCH_FROM = 8;

export function targetLabel(target: RuleTarget | null): string {
  if (!target) return "Unvollständig";
  if (target.ignore) return "Ignorieren";
  if (target.section === "EXPENSE") return target.columnName;
  return target.section === "INCOME" ? "Einnahme" : "Rücklage";
}

function sameTarget(a: RuleTarget | null, b: RuleTarget): boolean {
  if (!a || a.ignore !== b.ignore) return false;
  if (a.ignore || b.ignore) return true;
  if (a.section !== b.section) return false;
  return a.section !== "EXPENSE" || b.section !== "EXPENSE" || a.columnName === b.columnName;
}

function countLabel(n: number): string {
  return n === 1 ? "1 Umsatz" : `${n} Umsätze`;
}

function matches(rule: RuleView, query: string): boolean {
  const q = query.trim().toLocaleLowerCase("de-DE");
  if (!q) return true;
  return (
    rule.label.toLocaleLowerCase("de-DE").includes(q) ||
    targetLabel(rule.target).toLocaleLowerCase("de-DE").includes(q)
  );
}

/**
 * The household's learned merchant rules: a searchable list, a tap opens a
 * sheet to point the rule elsewhere or delete it. Viewers only read.
 */
export function RuleList({
  rules,
  columnNames,
  readOnly = false,
  grouped = false,
}: {
  rules: RuleView[];
  columnNames: string[];
  readOnly?: boolean;
  /** Mockup variant B: one section per target instead of A to Z. */
  grouped?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  const visible = useMemo(() => rules.filter((r) => matches(r, query)), [rules, query]);
  const open = rules.find((r) => r.id === openId) ?? null;

  const groups = useMemo(() => {
    if (!grouped) return [{ title: null as string | null, items: visible }];
    const map = new Map<string, RuleView[]>();
    for (const r of visible) {
      const key = targetLabel(r.target);
      map.set(key, [...(map.get(key) ?? []), r]);
    }
    const order = (name: string) => {
      const i = columnNames.indexOf(name);
      if (i >= 0) return i;
      return { Einnahme: 100, Rücklage: 101, Ignorieren: 102 }[name] ?? 99;
    };
    return Array.from(map, ([title, items]) => ({ title, items })).sort(
      (a, b) => order(a.title) - order(b.title),
    );
  }, [grouped, visible, columnNames]);

  function choose(rule: RuleView, target: RuleTargetInput) {
    startTransition(async () => {
      const res = await changeRuleTarget(rule.id, target);
      setOpenId(null);
      if (!res.ok) {
        toast.show({ text: "Das hat nicht geklappt." });
        return;
      }
      const where = targetLabel(target as RuleTarget);
      toast.show({
        text: res.moved > 0 ? `${rule.label} → ${where}, ${countLabel(res.moved)} verschoben` : `${rule.label} → ${where}`,
      });
    });
  }

  function remove(rule: RuleView) {
    startTransition(async () => {
      const deleted = await removeRule(rule.id);
      setOpenId(null);
      if (!deleted) {
        toast.show({ text: "Das hat nicht geklappt." });
        return;
      }
      toast.show({
        text: "Regel gelöscht",
        action: { label: "Rückgängig", onAction: () => startTransition(() => undoRemoveRule(deleted)) },
      });
    });
  }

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
            placeholder="Händler oder Spalte suchen"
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
          <section key={g.title ?? "all"} className="mt-4">
            {g.title && (
              <h2 className="mx-1 mb-2 flex items-baseline justify-between text-callout font-semibold text-muted">
                <span>{g.title}</span>
                <span className="text-caption tabular-nums">{g.items.length}</span>
              </h2>
            )}
            <Card padding="none" className="px-2 py-1.5">
              <ul>
                {g.items.map((r) => (
                  <li key={r.id}>
                    <RuleRow rule={r} showTarget={!grouped} readOnly={readOnly} onOpen={() => setOpenId(r.id)} />
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        ))
      )}

      <RuleSheet
        rule={open}
        columnNames={columnNames}
        busy={pending}
        onClose={() => setOpenId(null)}
        onChoose={choose}
        onDelete={remove}
      />
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}

function RuleRow({
  rule,
  showTarget,
  readOnly,
  onOpen,
}: {
  rule: RuleView;
  showTarget: boolean;
  readOnly: boolean;
  onOpen: () => void;
}) {
  const content = (
    <>
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold">
        {rule.label.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold">{rule.label}</span>
        <span className="block truncate text-caption text-muted">
          {showTarget && (
            <span className={cx("font-semibold", rule.columnMissing ? "text-warning" : "text-ink")}>
              {targetLabel(rule.target)}
              {rule.columnMissing && " fehlt"}
              {" · "}
            </span>
          )}
          {countLabel(rule.count)}
          {!showTarget && rule.columnMissing && <span className="font-semibold text-warning"> · Spalte fehlt</span>}
        </span>
      </span>
      {!readOnly && <IconChevronRight className="h-5 w-5 shrink-0 text-faint" />}
    </>
  );
  if (readOnly) return <div className="flex min-h-14 items-center gap-3 px-2 py-2">{content}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${rule.label}: ${targetLabel(rule.target)}, ${countLabel(rule.count)}. Ändern`}
      className={cx(
        "flex min-h-14 w-full items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken",
        "transition-colors duration-(--motion-fast) ease-standard",
        focusRing,
      )}
    >
      {content}
    </button>
  );
}

function RuleSheet({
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
  // A rule may point to a column the current month no longer has: still
  // offer it, so the sheet shows what the rule does today.
  const current = rule?.target && !rule.target.ignore && rule.target.section === "EXPENSE" ? rule.target.columnName : null;
  const names = current && !columnNames.includes(current) ? [...columnNames, current] : columnNames;

  return (
    <Sheet open={rule !== null} onClose={onClose} title={rule?.label ?? "Regel"}>
      {rule && (
        <>
          <p className="mx-1 -mt-1 text-caption text-muted">
            Neue Umsätze von {rule.label} landen automatisch hier. {countLabel(rule.count)} bisher.
          </p>

          <fieldset className="mt-5" disabled={busy}>
            <legend className="mx-1 text-caption font-semibold text-muted">Ausgaben-Spalte</legend>
            {names.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {names.map((name) => {
                  const target: RuleTarget = { ignore: false, section: "EXPENSE", columnName: name };
                  const missing = name === current && rule.columnMissing;
                  return (
                    <Chip
                      key={name}
                      selected={sameTarget(rule.target, target)}
                      onClick={() => onChoose(rule, target)}
                      className={cx(missing && "ring-2 ring-warning ring-inset")}
                    >
                      {name}
                      {missing && <span className="sr-only"> (fehlt im aktuellen Monat)</span>}
                    </Chip>
                  );
                })}
              </div>
            ) : (
              <p className="mx-1 mt-2 text-callout text-muted">Noch keine Ausgaben-Spalten.</p>
            )}
            {rule.columnMissing && (
              <p className="mx-1 mt-2 text-caption text-warning">
                „{current}“ gibt es im aktuellen Monat nicht. Umsätze bleiben dann in „Zu prüfen“.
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
                  key={targetLabel(target)}
                  selected={sameTarget(rule.target, target)}
                  onClick={() => onChoose(rule, target)}
                >
                  {targetLabel(target)}
                </Chip>
              ))}
            </div>
          </fieldset>

          <p className="mx-1 mt-5 text-caption text-muted">
            Bisher automatisch zugeordnete Umsätze ziehen mit. Was du von Hand zugeordnet hast, bleibt.
          </p>

          <Button
            variant="ghost"
            block
            className="mt-3 text-red-700 dark:text-red-400"
            onClick={() => onDelete(rule)}
            disabled={busy}
          >
            Regel löschen
          </Button>
        </>
      )}
    </Sheet>
  );
}
