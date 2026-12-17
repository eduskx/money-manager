"use client";

import { useState, useTransition } from "react";
import type { FreeAmountPeriod } from "@prisma/client";

import { setFreeAmountPeriod } from "@/lib/actions";
import { SegmentedControl } from "@/components/ui";

const OPTIONS = [
  { value: "DAY", label: "pro Tag" },
  { value: "WEEK", label: "pro Woche" },
] as const;

/**
 * Profil > Darstellung: whether the start page shows the free amount per day
 * or per week. Switches at once; saving runs in a transition behind it.
 * `period` is the stored value and only the start value.
 */
export function FreeAmountPeriodToggle({ period }: { period: FreeAmountPeriod }) {
  const [value, setValue] = useState<FreeAmountPeriod>(period);
  const [, startTransition] = useTransition();

  return (
    <SegmentedControl
      label="Frei verfügbar anzeigen"
      options={OPTIONS}
      value={value}
      onChange={(next) => {
        setValue(next);
        startTransition(() => setFreeAmountPeriod(next));
      }}
      className="w-56 max-w-full"
    />
  );
}
