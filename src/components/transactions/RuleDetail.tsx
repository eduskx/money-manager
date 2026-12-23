"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { changeRuleTarget, removeRule, type RuleTargetInput } from "@/lib/category-rule-actions";
import type { RuleView } from "@/lib/category-rules";
import type { RuleTarget } from "@/lib/transaction-rules";
import { IconChevronRight } from "@/components/icons";
import { Card, cx, focusRing, Toast, useToast } from "@/components/ui";

import { rememberDeletedRule } from "./rule-undo";
import { countLabel, targetLabel } from "./rule-labels";
import { RuleSheet } from "./RuleList";
import { FAILED } from "@/lib/messages";
import { useSectionLabels } from "@/components/SectionLabelsProvider";

/**
 * Top of a rule's page: where the merchant's transactions land. Editors tap
 * it to point the rule elsewhere or delete it (same sheet as before the
 * detail page existed). After a delete the rules list offers "Rückgängig".
 */
export function RuleTargetCard({
  rule,
  columnNames,
  readOnly = false,
}: {
  rule: RuleView;
  columnNames: string[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const sections = useSectionLabels();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function choose(target: RuleTargetInput) {
    startTransition(async () => {
      const res = await changeRuleTarget(rule.id, target);
      setOpen(false);
      if (!res.ok) {
        toast.show({ text: FAILED });
        return;
      }
      const where = targetLabel(target as RuleTarget, sections);
      toast.show({ text: res.moved > 0 ? `→ ${where}, ${countLabel(res.moved)} verschoben` : `→ ${where}` });
    });
  }

  function remove() {
    startTransition(async () => {
      const deleted = await removeRule(rule.id);
      if (!deleted) {
        setOpen(false);
        toast.show({ text: FAILED });
        return;
      }
      rememberDeletedRule(deleted);
      router.replace("/dashboard/umsaetze/regeln");
    });
  }

  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-caption text-muted">Landet in</span>
        <span className="block truncate text-body font-semibold">{targetLabel(rule.target, sections)}</span>
        {rule.columnMissing && (
          <span className="mt-0.5 block text-caption text-warning">Kategorie fehlt im aktuellen Monat</span>
        )}
      </span>
      {!readOnly && (
        <span className="flex shrink-0 items-center gap-0.5 text-callout font-semibold text-accent">
          Ändern
          <IconChevronRight className="h-5 w-5" />
        </span>
      )}
    </>
  );

  return (
    <>
      <Card padding="none" className="mt-4 px-2 py-1.5">
        {readOnly ? (
          <div className="flex min-h-14 items-center gap-3 px-2 py-2">{content}</div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={cx(
              "flex min-h-14 w-full items-center gap-3 rounded-tile px-2 py-2 text-left hover:bg-sunken",
              "transition-colors duration-(--motion-fast) ease-standard",
              focusRing,
            )}
          >
            {content}
          </button>
        )}
      </Card>
      {!readOnly && (
        <RuleSheet
          rule={open ? rule : null}
          columnNames={columnNames}
          busy={pending}
          onClose={() => setOpen(false)}
          onChoose={(_, target) => choose(target)}
          onDelete={() => remove()}
        />
      )}
      <Toast message={toast.message} onDismiss={toast.hide} />
    </>
  );
}
