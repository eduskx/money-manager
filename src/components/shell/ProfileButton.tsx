import Link from "next/link";

import { initialOf } from "@/lib/household";
import { getSessionUser } from "@/lib/user";
import { cx, focusRing } from "@/components/ui";

/**
 * Round avatar with the own initial, top right in every header. It leads to
 * the profile, where account, theme and color world live (prototype Desktop).
 */
export async function ProfileButton() {
  const user = await getSessionUser();
  if (!user) return null;
  return (
    <Link
      href="/dashboard/profil"
      aria-label="Profil und Einstellungen"
      className={cx(
        "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold text-ink",
        "transition-colors duration-(--motion-fast) ease-standard hover:bg-line",
        focusRing,
      )}
    >
      <span aria-hidden>{initialOf(user.name, user.email)}</span>
    </Link>
  );
}
