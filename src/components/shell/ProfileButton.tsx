import Link from "next/link";

import { loadConsentAttention } from "@/lib/bank/attention";
import { initialOf } from "@/lib/household";
import { getSessionUser } from "@/lib/user";
import { cx, focusRing } from "@/components/ui";

/**
 * Round avatar with the own initial, top right in every header. It leads to
 * the profile, where account, theme and color world live (prototype Desktop).
 * An exclamation badge appears from 14 days before one of the member's bank
 * consents ends: the profile is where it is renewed.
 */
export async function ProfileButton() {
  const [user, attention] = await Promise.all([getSessionUser(), loadConsentAttention()]);
  if (!user) return null;
  const alert = attention.length > 0;
  return (
    <Link
      href="/dashboard/profil"
      aria-label={alert ? "Profil und Einstellungen, Bankfreigabe verlängern" : "Profil und Einstellungen"}
      className={cx(
        "relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sunken text-body font-bold text-ink",
        "transition-colors duration-(--motion-fast) ease-standard hover:bg-line",
        focusRing,
      )}
    >
      <span aria-hidden>{initialOf(user.name, user.email)}</span>
      {alert && (
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-warning text-[12px] leading-none font-extrabold text-canvas ring-2 ring-canvas"
        >
          !
        </span>
      )}
    </Link>
  );
}
