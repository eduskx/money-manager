import { getActiveHousehold, listHouseholds } from "@/lib/household";
import { MAX_HOUSEHOLDS } from "@/lib/invites";
import { getSessionUser } from "@/lib/user";
import { HouseholdSwitcher } from "./HouseholdSwitcher";

/**
 * Server half of the switcher: loads the households once and decides which
 * buttons the sheet offers. The actions check the same rules again.
 */
export async function HouseholdTitle() {
  const user = await getSessionUser();
  if (!user) return null;
  const [active, households] = await Promise.all([
    getActiveHousehold(user.id),
    listHouseholds(user.id),
  ]);

  return (
    <HouseholdSwitcher
      households={households}
      activeId={active.id}
      canInvite={active.role === "OWNER" && !user.isGuest}
      canCreate={households.length < MAX_HOUSEHOLDS}
    />
  );
}
