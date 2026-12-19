"use client";

import { useState, type ReactNode } from "react";

import { ColumnSheet } from "@/components/budget/ColumnSheet";
import { TileTrigger } from "@/components/budget/TileTrigger";

type SheetProps = Omit<Parameters<typeof ColumnSheet>[0], "open" | "onClose">;

/**
 * A category row on Start that opens the category's sheet right there
 * (L4, 2026-12-19), the same sheet as in Budget. Closing it leaves you on
 * Start. A link, not a button, so viewers can still open it (ReadOnlyScope).
 */
export function StartColumnRow({
  sheet,
  label,
  className,
  children,
}: {
  sheet: SheetProps;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TileTrigger
        bare
        anchor={`spalte-${sheet.column.id}`}
        label={label}
        onOpen={() => setOpen(true)}
        className={className}
      >
        {children}
      </TileTrigger>
      <ColumnSheet open={open} onClose={() => setOpen(false)} {...sheet} />
    </>
  );
}
