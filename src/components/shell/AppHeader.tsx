import type { ReactNode } from "react";

import { HouseholdTitle } from "@/components/household/HouseholdTitle";

import { ProfileButton } from "./ProfileButton";

/**
 * Header of every dashboard page (prototype C): the household as title on
 * the left (tap = switcher sheet), on the right an optional page tool such
 * as the month chip, and the profile avatar.
 */
export function AppHeader({ tool }: { tool?: ReactNode }) {
  return (
    <header className="flex min-h-12 items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1">
        <HouseholdTitle />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {tool}
        <ProfileButton />
      </div>
    </header>
  );
}
