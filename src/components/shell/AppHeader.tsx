import type { ReactNode } from "react";

import { HouseholdTitle } from "@/components/household/HouseholdTitle";

import { ProfileButton } from "./ProfileButton";

/**
 * Header of every dashboard page: the household as title on the left (tap =
 * switcher sheet) and the profile avatar on the right. An optional page tool
 * such as the month chip gets its own full-width row below on phones (P3,
 * Edu's pick A, 2026-12-21), so the household name is never cut off; from
 * lg there is room for both in one row.
 */
export function AppHeader({ tool }: { tool?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 lg:flex-nowrap">
      <div className="flex min-h-12 min-w-0 flex-1">
        <HouseholdTitle />
      </div>
      {tool && <div className="order-last w-full lg:order-none lg:w-auto">{tool}</div>}
      <ProfileButton />
    </header>
  );
}
