import type { ReactNode } from "react";

/**
 * Wraps a page's editable content. For a viewer it becomes a disabled
 * <fieldset>: the browser then disables every input and button inside at
 * once (no prop drilling into each row), and the actions refuse anyway.
 * `contents` keeps the fieldset out of the layout.
 */
export function ReadOnlyScope({ readOnly, children }: { readOnly: boolean; children: ReactNode }) {
  if (!readOnly) return <>{children}</>;
  return (
    <>
      <p role="note" className="mt-4 rounded-field bg-sunken px-4 py-3 text-callout text-muted">
        Du bist Betrachter in diesem Haushalt: Du siehst alles, änderst aber nichts.
      </p>
      <fieldset disabled className="contents">
        {children}
      </fieldset>
    </>
  );
}
