import type { ReactNode } from "react";

import { IconChevronLeft } from "@/components/icons";
import { cx, focusRing } from "@/components/ui";

import { MonthLink } from "./MonthLink";

/**
 * Header of a page one level below a tab (an account, the template, the
 * profile): a back link that names where it leads, then the page title.
 * The tab bar stays visible, so this is never a dead end. The back link keeps
 * the chosen month when it leads to a month page.
 */
export function SubPageHeader({
  backHref,
  backLabel,
  title,
  subtitle,
  action,
}: {
  backHref: string;
  backLabel: string;
  /** Left out when the page shows its own heading (e.g. a merchant card). */
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Optional button on the right of the title row. */
  action?: ReactNode;
}) {
  return (
    <header>
      <MonthLink
        href={backHref}
        className={cx(
          "-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full pr-3 pl-1 text-callout font-semibold text-accent",
          "transition-colors duration-(--motion-fast) ease-standard hover:bg-surface",
          focusRing,
        )}
      >
        <IconChevronLeft className="h-5 w-5" />
        {backLabel}
      </MonthLink>
      {title !== undefined && (
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3 px-1">
          {/* Starts at the width of its longest word: a long title breaks
              between words beside the action, which only drops to its own row
              when a single word needs the space. */}
          <div className="min-w-0 grow basis-[min-content]">
            <h1 className="text-title break-words">{title}</h1>
            {subtitle && <p className="mt-1 text-callout text-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
    </header>
  );
}
