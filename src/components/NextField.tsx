"use client";

import { useSearchParams } from "next/navigation";

/**
 * Hidden `next` field for login and register: passes ?next= (e.g. the invite
 * link someone came from) on to the action, which validates it with
 * safeNextPath. Must sit inside <Suspense>, so the pages stay static.
 */
export function NextField() {
  const next = useSearchParams().get("next");
  return next ? <input type="hidden" name="next" value={next} /> : null;
}
