"use client";

import { useState } from "react";

import type { BookingTarget } from "@/lib/booking-picker";
import { IconPlus } from "@/components/icons";
import { useSectionLabels } from "@/components/SectionLabelsProvider";
import { Button } from "@/components/ui";

import { AddSheet } from "./AddSheet";

/**
 * "Neu" in a sheet of the Monatsgrundlage (Edu, 2026-12-23): the same button
 * and sheet as in a real month. "Aus Umsätzen" copies name and amount here,
 * because a booking can only be assigned to a real month.
 */
export function TemplateAdd({
  monthId,
  target,
  columnName = "",
}: {
  monthId: string;
  target: BookingTarget;
  /** Name of the category, for a category's sheet. */
  columnName?: string;
}) {
  const [adding, setAdding] = useState(false);
  const sections = useSectionLabels();
  return (
    <div className="mx-1 mt-5">
      <Button block onClick={() => setAdding(true)}>
        <IconPlus className="h-4 w-4" />
        Neu
      </Button>
      {adding && (
        <AddSheet
          monthId={monthId}
          month={null}
          target={target}
          hereName={target.kind === "column" ? columnName : sections[target.section].name}
          typedEntries
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}
