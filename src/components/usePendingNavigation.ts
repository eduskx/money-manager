"use client";

import { useOptimistic, useTransition } from "react";

/**
 * For controls that change the URL of the page they sit on (month, tab,
 * filter). Next keeps the old page until the server has answered and shows no
 * loading.tsx for it, so without this a tap seems to do nothing.
 *
 * `shown` is the tapped value right away. Spread `pendingProps` on the control:
 * the rest of the page then fades until the new content is there (rule
 * "data-page-pending" in globals.css), so old numbers never pass as new ones.
 */
export function usePendingNavigation<T>(current: T) {
  const [shown, setShown] = useOptimistic(current);
  const [pending, startTransition] = useTransition();

  function go(next: T, navigate: () => void) {
    startTransition(() => {
      setShown(next);
      navigate();
    });
  }

  return { shown, go, pendingProps: { "data-page-pending": pending || undefined, "aria-busy": pending } };
}
