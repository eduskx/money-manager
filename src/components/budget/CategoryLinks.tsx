"use client";

import { useEffect, useState } from "react";

import { categoryKey } from "@/lib/analytics";
import type { CategoryLinkInfo } from "@/lib/category-links";
import { loadCategoryLinks } from "@/lib/category-transaction-actions";
import type { YearMonth } from "@/lib/entry-match";
import { formatEuroWhole } from "@/lib/format";
import { bookingsHref } from "@/lib/search-filters";
import { Group, GroupLink } from "@/components/transactions/BookingRows";
import { verlaufHref } from "@/app/dashboard/verlauf/params";

/**
 * The ways out of a category's sheet (T5, Edu's pick A): all its bookings in
 * "Alle Umsätze", and its Verlauf. The links work at once, their numbers
 * load when the sheet opens.
 */
export function CategoryLinks({
  columnId,
  name,
  month,
  active,
}: {
  columnId: string;
  name: string;
  month: YearMonth;
  /** The sheet is open. */
  active: boolean;
}) {
  const [info, setInfo] = useState<CategoryLinkInfo | null>(null);

  useEffect(() => {
    if (!active) return;
    let stale = false;
    loadCategoryLinks(columnId).then((next) => {
      if (!stale) setInfo(next);
    });
    return () => {
      stale = true;
    };
  }, [active, columnId]);

  // The page left behind gets the sheet's anchor: "back" on the phone then
  // opens this category again, like the back link does.
  const remember = () =>
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#spalte-${columnId}`);

  return (
    <div className="mx-1 mt-5">
      <Group>
        <GroupLink
          href={`${bookingsHref({ category: categoryKey(name) })}&aus=${encodeURIComponent(columnId)}`}
          label={`Alle Umsätze in ${name}`}
          value={info?.count}
          onClick={remember}
        />
        <GroupLink
          href={verlaufHref("monate", month, name)}
          label="Verlauf ansehen"
          value={info?.average != null ? `Ø ${formatEuroWhole(info.average)}` : undefined}
          onClick={remember}
        />
      </Group>
    </div>
  );
}
