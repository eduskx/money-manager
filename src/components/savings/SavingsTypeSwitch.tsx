"use client";

import { useState, useTransition } from "react";

import { setSavingsAccountType } from "@/lib/actions";
import { SAVINGS_ACCOUNT_TYPES, SAVINGS_TYPE_INFO, type SavingsAccountType } from "@/lib/savings-types";
import { SegmentedControl } from "@/components/ui";

const OPTIONS = SAVINGS_ACCOUNT_TYPES.map((value) => ({
  value,
  label: SAVINGS_TYPE_INFO[value].label,
}));

/**
 * "Art des Kontos": switches the type at once (local state first, so the
 * control reacts without waiting for the server).
 */
export function SavingsTypeSwitch({ accountId, type }: { accountId: string; type: SavingsAccountType }) {
  const [value, setValue] = useState(type);
  const [, startTransition] = useTransition();

  function choose(next: SavingsAccountType) {
    if (next === value) return;
    setValue(next);
    const fd = new FormData();
    fd.set("id", accountId);
    fd.set("type", next);
    startTransition(() => setSavingsAccountType(fd));
  }

  return (
    <div>
      <p className="mx-1 text-caption font-semibold text-muted">Art des Kontos</p>
      <SegmentedControl
        label="Art des Kontos"
        options={OPTIONS}
        value={value}
        onChange={choose}
        className="mt-1.5"
      />
      <p className="mx-1 mt-1.5 text-[13px] text-faint">{SAVINGS_TYPE_INFO[value].description}</p>
    </div>
  );
}
